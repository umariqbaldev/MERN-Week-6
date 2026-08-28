# Week 6 — Assignment 1: Entities & migration

The Week-5 Task Management schema, rebuilt as TypeORM entities and built by a
generated migration. Node + TypeScript + TypeORM + PostgreSQL.

## Setup

```bash
npm install
cp .env.example .env     # then fill in your values
```

`.env` needs: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`.
The DataSource throws at startup if any is missing — there are no defaults in
source, so a misconfigured environment fails loudly instead of connecting to the
wrong database.

```bash
createdb taskmgr_orm            # or any name you put in DB_NAME
npm run migration:run           # builds all 7 tables
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run migration:run` | Apply pending migrations |
| `npm run migration:revert` | Undo the most recent migration |
| `npm run migration:show` | List applied / pending |
| `npm run migration:generate src/migrations/Name` | Diff entities against the DB and write a migration |
| `npm run typecheck` | `tsc --noEmit`, strict, no `any` |
| `npx ts-node src/verify.ts` | Run every Check from the brief (19 assertions) |

## Layout

```
src/
  data-source.ts                     W1 — config from .env, synchronize: false
  entities/
    User.ts                          C1
    Project.ts                       C1, W2 (@OneToMany side)
    ProjectMember.ts                 C2 — composite PK + role enum
    Task.ts                          W2, C3 (@JoinTable), C4 (status enum), X2 (@Index)
    Tag.ts                           C3 — plain inverse @ManyToMany
    Comment.ts                       C3 — both relations
  migrations/
    ...-InitialSchema.ts             C5 — the 7 tables, generated then read
    ...-AddIndexes.ts                X2 — indexes as a schema change
  migrations-challenge/
    ...-MakeTaskDescriptionNotNull.ts  X3 — see below
  verify.ts                          runs every Check
scripts/
  compare-with-week5.sh              diffs this schema against Week 5's SQL
```

## Verifying it against Week 5

The brief requires the same seven tables, not a similar set. To check rather than
assume:

```bash
./scripts/compare-with-week5.sh ../week5-assignment1/schema.sql
```

It builds one database from Week 5's `schema.sql`, another from this migration,
and diffs columns and keys. Result: **identical except three items**, all
explained in `PR_DESCRIPTION.md` — two of them required by the Week 6 spec.

## Challenge X3

`src/migrations-challenge/` is deliberately **outside** the DataSource's
`migrations` glob. Section 2.1 fixes `description` as nullable and C1 is graded on
matching it, so committing that migration into the live folder would drift the
schema away from spec on the next `migration:run`.

The file is committed, the generated SQL is quoted verbatim in its header, and the
risk analysis is in `PR_DESCRIPTION.md`. To run it, add the folder to the glob in
`data-source.ts` temporarily.

## Notes

- **`synchronize` is `false`** and stays that way. The schema only ever changes
  through a migration that was generated, read, and committed.
- **No credentials in source.** `grep -rn "password\|localhost" src/` returns only
  the variable *names*.
- **`migrations_history`** is the migration table (renamed from TypeORM's default
  `migrations` so it reads clearly next to the domain tables).
