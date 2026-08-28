#!/usr/bin/env bash
# =====================================================================
#  Week 6, Assignment 1 - prove the tables came back identical.
#
#  The brief says: "Your entities must produce these tables - not a
#  similar set with different names." This script is how that claim gets
#  checked instead of asserted. It builds one database from Week 5's
#  hand-written schema.sql and another from this week's migration, then
#  diffs the catalogue.
#
#  Usage:
#      ./scripts/compare-with-week5.sh path/to/week5/schema.sql
#
#  Requires: psql on PATH, and a role that can create databases.
#  Creates and drops two scratch databases: w5_cmp and w6_cmp.
# =====================================================================
set -euo pipefail

WEEK5_SCHEMA="${1:-}"
if [[ -z "$WEEK5_SCHEMA" || ! -f "$WEEK5_SCHEMA" ]]; then
  echo "usage: $0 path/to/week5/schema.sql" >&2
  exit 1
fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> building w5_cmp from Week 5 schema.sql"
dropdb --if-exists w5_cmp; createdb w5_cmp
psql -q -v ON_ERROR_STOP=1 -d w5_cmp -f "$WEEK5_SCHEMA"

echo "==> building w6_cmp from this week's migration"
dropdb --if-exists w6_cmp; createdb w6_cmp
( cd "$HERE" && DB_NAME=w6_cmp npm run --silent migration:run >/dev/null )

DOMAIN="'users','projects','project_members','tasks','tags','task_tags','comments'"

COLS="SELECT table_name||'.'||column_name||' | '||data_type||' | null='||is_nullable
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name IN ($DOMAIN)
      ORDER BY table_name, column_name;"

KEYS="SELECT c.conrelid::regclass||' | '||
        CASE c.contype WHEN 'p' THEN 'PK' WHEN 'f' THEN 'FK' WHEN 'u' THEN 'UNIQUE' END
        ||' | '||pg_get_constraintdef(c.oid)
      FROM pg_constraint c
      JOIN pg_class t ON t.oid=c.conrelid
      JOIN pg_namespace n ON n.oid=t.relnamespace
      WHERE n.nspname='public' AND c.contype IN ('p','f','u') AND t.relname IN ($DOMAIN)
      ORDER BY 1;"

echo
echo "############ COLUMNS ############"
psql -t -A -d w5_cmp -c "$COLS" > /tmp/w5_cols.txt
psql -t -A -d w6_cmp -c "$COLS" > /tmp/w6_cols.txt
if diff /tmp/w5_cols.txt /tmp/w6_cols.txt; then
  echo "IDENTICAL - every column matches Week 5"
else
  echo "^^ differences above. The two enum columns (role, status) are EXPECTED:"
  echo "   Week 6 section 2.1 specifies them as enums where Week 5 used TEXT + CHECK."
fi

echo
echo "############ PRIMARY / FOREIGN / UNIQUE KEYS ############"
psql -t -A -d w5_cmp -c "$KEYS" | sed 's/ *$//' > /tmp/w5_keys.txt
psql -t -A -d w6_cmp -c "$KEYS" | sed 's/ *$//' > /tmp/w6_keys.txt
if diff /tmp/w5_keys.txt /tmp/w6_keys.txt; then
  echo "IDENTICAL - every key and ON DELETE action matches Week 5"
else
  echo "^^ differences above. Two are known TypeORM artefacts, both harmless:"
  echo "   * task_tags owning FK gains ON UPDATE CASCADE (no decorator removes it;"
  echo "     inert because identity primary keys are never updated)"
  echo "   * task_tags primary key is auto-named (@JoinTable exposes no option"
  echo "     to name it). Same columns, same behaviour, different label."
fi

echo
echo "############ COUNTS ############"
printf 'columns     w5=%s  w6=%s\n' "$(wc -l < /tmp/w5_cols.txt)" "$(wc -l < /tmp/w6_cols.txt)"
printf 'key constr. w5=%s  w6=%s\n' "$(wc -l < /tmp/w5_keys.txt)" "$(wc -l < /tmp/w6_keys.txt)"

dropdb --if-exists w5_cmp; dropdb --if-exists w6_cmp
echo
echo "==> scratch databases dropped."
