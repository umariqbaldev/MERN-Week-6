import { MigrationInterface, QueryRunner } from 'typeorm';

/* =====================================================================
 *  Week 6, Assignment 1 - CHALLENGE X3  (optional, extra marks)
 *
 *  "Change one column - for example make Task.description non-nullable -
 *   generate a second migration, and read the diff it produces."
 *
 *  ---------------------------------------------------------------------
 *  WHY THIS FILE LIVES IN src/migrations-challenge/ AND NOT src/migrations/
 *
 *  Section 2.1 of the brief fixes `description` as NULLABLE, and C1 is
 *  graded on the entities matching that list exactly. Committing this
 *  migration into the live folder would drift the schema away from the
 *  specified one on the next `migration:run`.
 *
 *  So it is committed - as the challenge asks - but kept out of the
 *  DataSource's `migrations` glob, and the entity stays nullable. Run it
 *  deliberately to see the behaviour:
 *
 *    npx typeorm-ts-node-commonjs -d src/data-source.ts migration:run \
 *        --transaction each
 *
 *  ...after temporarily adding this folder to the glob. The point of the
 *  exercise is reading the SQL and knowing the risk, not shipping it.
 *  ---------------------------------------------------------------------
 *
 *  WHAT TYPEORM ACTUALLY GENERATED - verbatim, one line each way:
 *
 *      up:   ALTER TABLE "tasks" ALTER COLUMN "description" SET NOT NULL
 *      down: ALTER TABLE "tasks" ALTER COLUMN "description" DROP NOT NULL
 *
 *  Reading it: TypeORM ALTERS THE COLUMN IN PLACE. It does not drop and
 *  recreate the column, so no data in `description` is thrown away and
 *  the column keeps its position and its dependent objects. That is the
 *  good news, and it is the first thing to check in any generated
 *  migration - a drop-and-recreate would silently destroy every value in
 *  that column.
 *
 *  MEASURED FAILURE MODE. Run against a table that already holds a NULL:
 *
 *      ERROR:  column "description" of relation "tasks" contains null values
 *      SQLSTATE 23502
 *
 *  The migration aborts, its transaction rolls back, and the row count is
 *  unchanged - verified: 2 tasks before, 2 tasks after, 1 still NULL. So
 *  the failure is safe but it IS a failure: on a real deployment the
 *  release stops here, half-applied if the runner is not transactional.
 *
 *  The `down` is also not a true inverse. It restores the constraint but
 *  cannot restore the NULLs that a backfill replaced - so rolling back
 *  this migration leaves '' where NULL used to be. A migration whose
 *  down() cannot undo its data change is one you only run with a backup.
 *
 *  A second, quieter cost: `SET NOT NULL` takes an ACCESS EXCLUSIVE lock
 *  on `tasks` for the duration. From PostgreSQL 12 the scan can be
 *  skipped when a matching CHECK constraint already proves the column has
 *  no NULLs; without that it reads every row, and on a large table that
 *  lock blocks all reads and writes.
 *
 *  THE SAFE VERSION, implemented below in three steps rather than one:
 *    1. backfill the NULLs to a defined value
 *    2. add a validated CHECK so the NOT NULL scan can be skipped
 *    3. set NOT NULL, then drop the now-redundant CHECK
 *
 *  On a genuinely large, busy table even this is too blunt, and the
 *  zero-downtime recipe is: add the CHECK as NOT VALID, VALIDATE it in a
 *  separate transaction (which takes a weaker lock), then SET NOT NULL.
 * ===================================================================== */

export class MakeTaskDescriptionNotNull1787652158916
    implements MigrationInterface
{
    name = 'MakeTaskDescriptionNotNull1787652158916';

    public async up(queryRunner: QueryRunner): Promise<void> {
        /* Step 1 - backfill. Without this the next statement fails with
           23502 on any table that already holds a NULL. Empty string is
           used rather than a placeholder like 'n/a' because '' is
           unambiguously "no description" and cannot be mistaken for real
           content by a later reader. */
        const backfilled: Array<{ id: number }> = await queryRunner.query(
            `UPDATE "tasks" SET "description" = '' WHERE "description" IS NULL RETURNING "id"`,
        );
        // eslint-disable-next-line no-console
        console.log(
            `[X3] backfilled ${backfilled.length} row(s) with an empty description`,
        );

        /* Step 2 - a validated CHECK proving there are no NULLs left.
           From PostgreSQL 12 onward SET NOT NULL can use this to skip its
           own full table scan, which shortens the exclusive lock. */
        await queryRunner.query(
            `ALTER TABLE "tasks" ADD CONSTRAINT "tasks_description_not_null_tmp" CHECK ("description" IS NOT NULL)`,
        );

        /* Step 3 - the actual change TypeORM generated, plus cleanup. */
        await queryRunner.query(
            `ALTER TABLE "tasks" ALTER COLUMN "description" SET NOT NULL`,
        );
        await queryRunner.query(
            `ALTER TABLE "tasks" DROP CONSTRAINT "tasks_description_not_null_tmp"`,
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        /* Honest limitation: this restores the CONSTRAINT but not the DATA.
           The rows the backfill turned from NULL into '' stay '' - that
           information is gone. If restoring them mattered, up() would have
           had to copy the affected ids into a side table first. */
        await queryRunner.query(
            `ALTER TABLE "tasks" ALTER COLUMN "description" DROP NOT NULL`,
        );
    }
}
