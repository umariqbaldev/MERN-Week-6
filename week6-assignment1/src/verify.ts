/* =====================================================================
 *  CMIT Internship Program - Week 6, Assignment 1
 *  File: src/verify.ts
 *
 *  Runs every "Check" from the brief and every acceptance criterion, and
 *  exits non-zero on the first failure.
 *
 *      npx ts-node src/verify.ts
 *
 *  This is not a required deliverable. It exists because "the migration
 *  creates a composite primary key" and "saving a role outside the four
 *  values is rejected by the database" are claims, and a claim you have
 *  not executed is a guess.
 *
 *  Everything runs inside a transaction that is rolled back, so the
 *  database is left exactly as it was found.
 * ===================================================================== */

import 'reflect-metadata';
import { AppDataSource } from './data-source';
import { User } from './entities/User';
import { Project } from './entities/Project';
import { ProjectMember, ProjectRole } from './entities/ProjectMember';
import { Task, TaskStatus } from './entities/Task';
import { Tag } from './entities/Tag';
import { Comment } from './entities/Comment';
import { EntityManager, QueryFailedError } from 'typeorm';

let passed = 0;
let failed = 0;

function pass(label: string, detail = ''): void {
    passed++;
    console.log(`PASS  ${label}${detail ? `  ->  ${detail}` : ''}`);
}

function fail(label: string, detail: string): void {
    failed++;
    console.error(`FAIL  ${label}  ->  ${detail}`);
}

/**
 * Assert that a write is refused by the DATABASE, not by TypeScript.
 *
 * The inner `manager.transaction()` matters: in PostgreSQL a failed
 * statement aborts the WHOLE transaction, and every later statement then
 * fails with 25P02 "current transaction is aborted". A nested
 * transaction is issued as a SAVEPOINT, so the expected failure rolls
 * back only to that savepoint and the outer transaction stays usable.
 * Without this, only the first negative test would run.
 */
async function expectRejected(
    manager: EntityManager,
    label: string,
    fn: (m: EntityManager) => Promise<unknown>,
): Promise<void> {
    try {
        await manager.transaction(async (savepoint) => {
            await fn(savepoint);
        });
        fail(label, 'the write was ACCEPTED');
    } catch (error) {
        if (error instanceof QueryFailedError) {
            const message = error.message.split('\n')[0] ?? error.message;
            pass(label, message);
        } else {
            fail(label, `unexpected error type: ${String(error)}`);
        }
    }
}

async function main(): Promise<void> {
    await AppDataSource.initialize();

    // ---- W1: synchronize must be off -------------------------------
    if (AppDataSource.options.synchronize === false) {
        pass('W1  synchronize is false');
    } else {
        fail('W1  synchronize is false', String(AppDataSource.options.synchronize));
    }

    // ---- C1: all six entities registered ---------------------------
    const registered = AppDataSource.entityMetadatas.map((m) => m.tableName).sort();
    const expected = [
        'comments',
        'project_members',
        'projects',
        'tags',
        'task_tags',
        'tasks',
        'users',
    ];
    // task_tags is a junction table TypeORM manages, so it appears in the
    // schema without being one of the six entity classes.
    const missing = expected.filter(
        (t) => !registered.includes(t) && t !== 'task_tags',
    );
    if (missing.length === 0) {
        pass('C1  all six entities registered', registered.join(', '));
    } else {
        fail('C1  all six entities registered', `missing: ${missing.join(', ')}`);
    }

    // ---- W2 / C2 / C3: the schema the migration actually built ------
    const q = AppDataSource.createQueryRunner();
    await q.connect();

    const tables: Array<{ table_name: string }> = await q.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
            AND table_name IN ('users','projects','project_members','tasks','tags','task_tags','comments')
          ORDER BY table_name`,
    );
    if (tables.length === 7) {
        pass('C5  all 7 domain tables exist after migration:run');
    } else {
        fail('C5  all 7 domain tables exist', `found ${tables.length}`);
    }

    // W2: project_id lives on tasks, and there is no task_id on projects
    const tasksCols: Array<{ column_name: string }> = await q.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema='public' AND table_name='tasks'`,
    );
    const projectsCols: Array<{ column_name: string }> = await q.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema='public' AND table_name='projects'`,
    );
    const hasProjectId = tasksCols.some((c) => c.column_name === 'project_id');
    const hasTaskId = projectsCols.some((c) => c.column_name === 'task_id');
    if (hasProjectId && !hasTaskId) {
        pass('W2  project_id is on tasks, no task_id on projects');
    } else {
        fail(
            'W2  FK is on the @ManyToOne side',
            `tasks.project_id=${hasProjectId}, projects.task_id=${hasTaskId}`,
        );
    }

    // C2: composite PK with no surrogate id
    const pmPk: Array<{ cols: string }> = await q.query(
        `SELECT string_agg(a.attname, ',' ORDER BY k.ord) AS cols
           FROM pg_constraint c
           CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
          WHERE c.contype='p' AND c.conrelid='project_members'::regclass`,
    );
    const pmHasId = (
        await q.query(
            `SELECT 1 FROM information_schema.columns
              WHERE table_schema='public' AND table_name='project_members' AND column_name='id'`,
        )
    ).length;
    if (pmPk[0]?.cols === 'user_id,project_id' && pmHasId === 0) {
        pass('C2  project_members PK is (user_id, project_id) with no surrogate id');
    } else {
        fail('C2  composite PK', `cols=${pmPk[0]?.cols}, surrogate id present=${pmHasId > 0}`);
    }

    // C3: exactly ONE join table, with a composite PK
    const joinTables: Array<{ table_name: string }> = await q.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema='public' AND table_name LIKE '%task%tag%'`,
    );
    if (joinTables.length === 1 && joinTables[0]?.table_name === 'task_tags') {
        pass('C3  exactly one join table, named task_tags');
    } else {
        fail(
            'C3  exactly one join table',
            `found: ${joinTables.map((t) => t.table_name).join(', ') || 'none'}`,
        );
    }

    // C4 / C2: the enum TYPES exist in the database
    const enums: Array<{ typname: string; labels: string }> = await q.query(
        `SELECT t.typname, string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS labels
           FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
           JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname='public' GROUP BY t.typname ORDER BY t.typname`,
    );
    const taskStatus = enums.find((e) => e.typname === 'task_status');
    const roleEnum = enums.find((e) => e.typname === 'project_member_role');
    if (taskStatus?.labels === 'todo,in_progress,done') {
        pass('C4  task_status enum type exists', taskStatus.labels);
    } else {
        fail('C4  task_status enum', taskStatus?.labels ?? 'type not found');
    }
    if (roleEnum?.labels === 'owner,admin,member,viewer') {
        pass('C2  project_member_role enum type exists', roleEnum.labels);
    } else {
        fail('C2  role enum', roleEnum?.labels ?? 'type not found');
    }

    // X1: every ON DELETE action matches Week 5
    const fks: Array<{ conname: string; def: string }> = await q.query(
        `SELECT c.conname, pg_get_constraintdef(c.oid) AS def
           FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
           JOIN pg_namespace n ON n.oid=t.relnamespace
          WHERE n.nspname='public' AND c.contype='f' ORDER BY c.conname`,
    );
    const wanted: Record<string, string> = {
        projects_owner_id_fkey: 'ON DELETE RESTRICT',
        project_members_user_id_fkey: 'ON DELETE CASCADE',
        project_members_project_id_fkey: 'ON DELETE CASCADE',
        tasks_project_id_fkey: 'ON DELETE CASCADE',
        tasks_assignee_id_fkey: 'ON DELETE SET NULL',
        task_tags_task_id_fkey: 'ON DELETE CASCADE',
        task_tags_tag_id_fkey: 'ON DELETE CASCADE',
        comments_task_id_fkey: 'ON DELETE CASCADE',
        comments_author_id_fkey: 'ON DELETE RESTRICT',
    };
    const wrong = Object.entries(wanted).filter(([name, action]) => {
        const found = fks.find((f) => f.conname === name);
        return !found || !found.def.includes(action);
    });
    if (wrong.length === 0) {
        pass(`X1  all ${Object.keys(wanted).length} ON DELETE actions match Week 5`);
    } else {
        fail('X1  ON DELETE actions', wrong.map(([n]) => n).join(', '));
    }

    // X2: the four indexes exist
    const idx: Array<{ indexname: string }> = await q.query(
        `SELECT indexname FROM pg_indexes
          WHERE schemaname='public' AND indexname LIKE 'idx_%' ORDER BY indexname`,
    );
    if (idx.length >= 4) {
        pass(`X2  ${idx.length} indexes created by migration`,
            idx.map((i) => i.indexname).join(', '));
    } else {
        fail('X2  indexes', `only ${idx.length} found - run migration:run`);
    }

    await q.release();

    // ---- behaviour: the DATABASE enforces the rules ----------------
    // All writes happen inside a transaction that is rolled back at the end.
    await AppDataSource.transaction(async (m: EntityManager) => {
        const u1 = await m.save(m.create(User, { name: 'V One', email: 'v1@example.com' }));
        const u2 = await m.save(m.create(User, { name: 'V Two', email: 'v2@example.com' }));
        const p1 = await m.save(m.create(Project, { name: 'V Project', ownerId: u1.id }));
        const tag = await m.save(m.create(Tag, { name: 'v-tag' }));

        await m.save(m.create(ProjectMember, {
            userId: u1.id, projectId: p1.id, role: ProjectRole.OWNER,
        }));
        pass('C2  a valid membership row saves');

        // duplicate (user_id, project_id) must be rejected
        await expectRejected(m,
            'C2  duplicate (user_id, project_id) rejected',
            (sp) => sp.query(
                `INSERT INTO project_members (user_id, project_id, role) VALUES ($1,$2,'admin')`,
                [u1.id, p1.id],
            ),
        );

        // role outside the enum must be rejected BY THE DATABASE
        await expectRejected(m,
            "C2  role = 'boss' rejected by the enum type",
            (sp) => sp.query(
                `INSERT INTO project_members (user_id, project_id, role) VALUES ($1,$2,'boss')`,
                [u2.id, p1.id],
            ),
        );

        // status outside the enum must be rejected BY THE DATABASE
        await expectRejected(m,
            "C4  status = 'blocked' rejected by the enum type",
            (sp) => sp.query(
                `INSERT INTO tasks (title, status, project_id) VALUES ('bad','blocked',$1)`,
                [p1.id],
            ),
        );

        // priority outside 1..5 must be rejected by the CHECK
        await expectRejected(m,
            'C1  priority = 9 rejected by the CHECK',
            (sp) => sp.query(
                `INSERT INTO tasks (title, priority, project_id) VALUES ('bad',9,$1)`,
                [p1.id],
            ),
        );

        // W2: a task saves with assignee null
        const unassigned = await m.save(m.create(Task, {
            title: 'V unassigned', projectId: p1.id, assigneeId: null,
            status: TaskStatus.TODO, priority: 3, description: null, dueDate: null,
        }));
        if (unassigned.assigneeId === null) {
            pass('W2  a task saves with assignee set to null');
        } else {
            fail('W2  nullable assignee', String(unassigned.assigneeId));
        }

        // C3: attaching tags writes rows in the one join table
        const tagged = await m.save(m.create(Task, {
            title: 'V tagged', projectId: p1.id, tags: [tag],
            status: TaskStatus.TODO, priority: 1, description: null,
            assigneeId: null, dueDate: null,
        }));
        const linkRows: Array<{ n: string }> = await m.query(
            `SELECT count(*)::text AS n FROM task_tags WHERE task_id = $1`, [tagged.id],
        );
        if (linkRows[0]?.n === '1') {
            pass('C3  attaching a tag writes one task_tags row');
        } else {
            fail('C3  join table write', `${linkRows[0]?.n ?? '0'} rows`);
        }

        await m.save(m.create(Comment, {
            taskId: tagged.id, authorId: u1.id, body: 'v comment',
        }));

        // X1: deleting a project through the repository cascades
        const before: Array<{ n: string }> = await m.query(
            `SELECT count(*)::text AS n FROM tasks WHERE project_id = $1`, [p1.id],
        );
        await m.delete(Project, { id: p1.id });
        const after: Array<{ n: string }> = await m.query(
            `SELECT count(*)::text AS n FROM tasks WHERE project_id = $1`, [p1.id],
        );
        const members: Array<{ n: string }> = await m.query(
            `SELECT count(*)::text AS n FROM project_members WHERE project_id = $1`, [p1.id],
        );
        if (before[0]?.n !== '0' && after[0]?.n === '0' && members[0]?.n === '0') {
            pass('X1  deleting a project via the repository cascaded',
                `${before[0]?.n} tasks -> 0, memberships -> 0`);
        } else {
            fail('X1  cascade through repository',
                `before=${before[0]?.n} after=${after[0]?.n} members=${members[0]?.n}`);
        }

        // Roll everything back.
        throw new RollbackSignal();
    }).catch((error: unknown) => {
        if (!(error instanceof RollbackSignal)) throw error;
    });

    pass('all verification writes rolled back - database untouched');

    await AppDataSource.destroy();

    console.log('');
    console.log('='.repeat(62));
    console.log(` ${passed} passed, ${failed} failed`);
    console.log('='.repeat(62));
    if (failed > 0) process.exit(1);
}

/** Sentinel used to roll the verification transaction back. */
class RollbackSignal extends Error {
    constructor() {
        super('rollback');
        this.name = 'RollbackSignal';
    }
}

main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
});
