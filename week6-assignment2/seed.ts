/* =====================================================================
 *  CMIT Internship Program - Week 6, Assignment 2: Seed & typed queries
 *  File: src/seed.ts        (problem W1)
 *
 *  The Week-5 seed.sql, rewritten using TypeORM's repository API.
 *
 *  Volumes loaded (matching seed.sql's minimums and beyond):
 *       users            >= 6    ->  6
 *       projects         >= 3    ->  3
 *       project_members  >= 6    -> 10   (all four roles represented)
 *       tasks            >= 15   -> 15
 *       tags             >= 6    ->  6
 *       task_tags        >= 20   -> 23
 *       comments         >= 10   -> 10
 *
 *  Special cases preserved from seed.sql (Assignment 2 queries need them):
 *    (a) tasks with assignee = NULL              -> tasks 6 and 13
 *    (b) a past due_date on a task NOT done      -> tasks 8, 13, 15
 *    (c) a project with zero tasks               -> project 3 (Cirrus)
 *    (d) a user with zero tasks                  -> user 6 (Usman)
 *    (e) tasks with NULL due_date                -> tasks 7 and 11
 *    (f) tasks with zero tags                    -> tasks 6 and 11
 *    (g) tasks with zero comments                -> 9 of the 15 tasks
 *    (h) a deliberate tie for 3rd place on done-task count (X1):
 *        Ayesha 3, Bilal 2, Fatima 1 and Hina 1 tie at third
 *
 *  Run:  npx ts-node src/seed.ts
 * ===================================================================== */

import 'reflect-metadata';
import { AppDataSource } from './data-source';
import { User } from './entities/User';
import { Project } from './entities/Project';
import { ProjectMember, ProjectRole } from './entities/ProjectMember';
import { Task, TaskStatus } from './entities/Task';
import { Tag } from './entities/Tag';
import { Comment } from './entities/Comment';

/** Returns an ISO date string offset from today by `days` (negative = past). */
function relativeDate(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);   // 'YYYY-MM-DD'
}

async function seed(): Promise<void> {
    await AppDataSource.initialize();
    console.log('Connected to database.');

    /* ------------------------------------------------------------------
     * Clear existing data in dependency order (children before parents)
     * so the seed is idempotent - re-running it does not collide.
     * ---------------------------------------------------------------- */
    const queryRunner = AppDataSource.createQueryRunner();
    await queryRunner.query(
        `TRUNCATE comments, task_tags, tags, tasks, project_members, projects, users
         RESTART IDENTITY CASCADE`,
    );
    await queryRunner.release();

    /* ---- Repositories ---- */
    const userRepo    = AppDataSource.getRepository(User);
    const projectRepo = AppDataSource.getRepository(Project);
    const memberRepo  = AppDataSource.getRepository(ProjectMember);
    const taskRepo    = AppDataSource.getRepository(Task);
    const tagRepo     = AppDataSource.getRepository(Tag);
    const commentRepo = AppDataSource.getRepository(Comment);

    /* ------------------------------------------------------------------
     * 1. USERS  (6)
     *    User 6 (Usman) is never assigned a task - he is the "zero tasks
     *    must still appear" case for Q3.
     * ---------------------------------------------------------------- */
    const users = await userRepo.save([
        { id: 1, name: 'Ayesha Khan',  email: 'ayesha.khan@example.com' },
        { id: 2, name: 'Bilal Ahmed',  email: 'bilal.ahmed@example.com' },
        { id: 3, name: 'Fatima Noor',  email: 'fatima.noor@example.com' },
        { id: 4, name: 'Daniyal Raza', email: 'daniyal.raza@example.com' },
        { id: 5, name: 'Hina Saeed',   email: 'hina.saeed@example.com' },
        { id: 6, name: 'Usman Tariq',  email: 'usman.tariq@example.com' },
    ]);
    console.log(`  users:           ${users.length}`);

    /* ------------------------------------------------------------------
     * 2. PROJECTS  (3)
     *    Project 3 (Cirrus) deliberately has no tasks - Q7's answer.
     * ---------------------------------------------------------------- */
    const projects = await projectRepo.save([
        { id: 1, name: 'Apollo Web Platform',  ownerId: 1 },
        { id: 2, name: 'Beacon Mobile App',    ownerId: 2 },
        { id: 3, name: 'Cirrus Data Pipeline', ownerId: 3 },
    ]);
    console.log(`  projects:        ${projects.length}`);

    /* ------------------------------------------------------------------
     * 3. PROJECT_MEMBERS  (10 rows, all four roles represented)
     *    The owner role mirrors projects.owner_id.
     * ---------------------------------------------------------------- */
    const members = await memberRepo.save([
        { userId: 1, projectId: 1, role: ProjectRole.OWNER },
        { userId: 2, projectId: 1, role: ProjectRole.ADMIN },
        { userId: 3, projectId: 1, role: ProjectRole.MEMBER },
        { userId: 4, projectId: 1, role: ProjectRole.VIEWER },
        { userId: 2, projectId: 2, role: ProjectRole.OWNER },
        { userId: 3, projectId: 2, role: ProjectRole.ADMIN },
        { userId: 5, projectId: 2, role: ProjectRole.MEMBER },
        { userId: 1, projectId: 2, role: ProjectRole.VIEWER },
        { userId: 3, projectId: 3, role: ProjectRole.OWNER },
        { userId: 6, projectId: 3, role: ProjectRole.VIEWER },
    ]);
    console.log(`  project_members: ${members.length}`);

    /* ------------------------------------------------------------------
     * 4. TASKS  (15)   projects 1 and 2 only; project 3 stays empty
     *
     *    due_date is written relative to today, matching seed.sql's
     *    CURRENT_DATE arithmetic so overdue rows stay honest on re-run.
     * ---------------------------------------------------------------- */
    const tasks = await taskRepo.save([
        // ---- Apollo Web Platform (project 1) ----
        {
            id: 1,  title: 'Design database schema',
            description: 'Tables, keys and constraints for the task domain.',
            status: TaskStatus.DONE, priority: 5, projectId: 1, assigneeId: 1,
            dueDate: relativeDate(-38),
        },
        {
            id: 2,  title: 'Set up CI pipeline',
            description: 'Lint, typecheck and test on every pull request.',
            status: TaskStatus.DONE, priority: 4, projectId: 1, assigneeId: 1,
            dueDate: relativeDate(-33),
        },
        {
            id: 3,  title: 'Write API contract',
            description: 'Agree request/response shapes before coding.',
            status: TaskStatus.DONE, priority: 3, projectId: 1, assigneeId: 1,
            dueDate: relativeDate(-28),
        },
        {
            id: 4,  title: 'Build login page',
            description: 'Form, validation and error states.',
            status: TaskStatus.IN_PROGRESS, priority: 4, projectId: 1, assigneeId: 2,
            dueDate: relativeDate(+8),
        },
        {
            id: 5,  title: 'Fix pagination bug',
            description: 'Page 2 repeated the last row of page 1.',
            status: TaskStatus.DONE, priority: 2, projectId: 1, assigneeId: 2,
            dueDate: relativeDate(-16),
        },
        {
            id: 6,  title: 'Add audit logging',
            description: 'Nobody picked this up yet - unassigned on purpose.',
            status: TaskStatus.TODO, priority: 3, projectId: 1, assigneeId: null, // (a) NULL assignee
            dueDate: relativeDate(+15),
        },
        {
            id: 7,  title: 'Refactor task service',
            description: 'No deadline agreed yet - NULL due_date on purpose.',
            status: TaskStatus.TODO, priority: 3, projectId: 1, assigneeId: 3,
            dueDate: null,   // (e) NULL due_date
        },
        {
            id: 8,  title: 'Upgrade PostgreSQL to 16',
            description: 'Past its due date and still open.',
            status: TaskStatus.TODO, priority: 5, projectId: 1, assigneeId: 4,
            dueDate: relativeDate(-12),  // (b) overdue, not done
        },
        {
            id: 9,  title: 'Archive old projects',
            description: 'Past its due date but finished - must NOT count as overdue.',
            status: TaskStatus.DONE, priority: 1, projectId: 1, assigneeId: 3,
            dueDate: relativeDate(-7),
        },

        // ---- Beacon Mobile App (project 2) ----
        {
            id: 10, title: 'Push notification service',
            description: 'APNs and FCM behind one interface.',
            status: TaskStatus.IN_PROGRESS, priority: 4, projectId: 2, assigneeId: 2,
            dueDate: relativeDate(+13),
        },
        {
            id: 11, title: 'Onboarding walkthrough',
            description: 'Three-screen intro; no date and no tags on purpose.',
            status: TaskStatus.TODO, priority: 2, projectId: 2, assigneeId: 5,
            dueDate: null,   // (e) NULL due_date
        },
        {
            id: 12, title: 'Crash reporting integration',
            description: 'Symbolicated stack traces in the dashboard.',
            status: TaskStatus.DONE, priority: 3, projectId: 2, assigneeId: 5,
            dueDate: relativeDate(-20),
        },
        {
            id: 13, title: 'Offline mode spike',
            description: 'Overdue AND unassigned - the row that decides whether '
                       + 'Q5 uses an INNER JOIN or a LEFT JOIN to users.',
            status: TaskStatus.TODO, priority: 3, projectId: 2, assigneeId: null, // (a) + (b)
            dueDate: relativeDate(-9),
        },
        {
            id: 14, title: 'App store screenshots',
            description: 'Six devices, light and dark.',
            status: TaskStatus.DONE, priority: 2, projectId: 2, assigneeId: 2,
            dueDate: relativeDate(-5),
        },
        {
            id: 15, title: 'Accessibility audit',
            description: 'Overdue and in progress.',
            status: TaskStatus.IN_PROGRESS, priority: 5, projectId: 2, assigneeId: 4,
            dueDate: relativeDate(-3),  // (b) overdue, not done
        },
    ]);
    console.log(`  tasks:           ${tasks.length}`);

    /* ------------------------------------------------------------------
     * 5. TAGS  (6)
     * ---------------------------------------------------------------- */
    const tags = await tagRepo.save([
        { id: 1, name: 'bug' },
        { id: 2, name: 'feature' },
        { id: 3, name: 'backend' },
        { id: 4, name: 'frontend' },
        { id: 5, name: 'urgent' },
        { id: 6, name: 'tech-debt' },
    ]);
    console.log(`  tags:            ${tags.length}`);

    /* ------------------------------------------------------------------
     * 6. TASK_TAGS  (23 rows via the many-to-many relation)
     *
     *    TypeORM manages the join table through the `tags` relation on
     *    Task, so we load each task, set its tags array, and save. This
     *    is the ORM way; a raw INSERT INTO task_tags would bypass the
     *    entity and defeat the point of the assignment.
     *
     *    Tasks 6 and 11 have NO tags (special case f).
     * ---------------------------------------------------------------- */
    const tagMap = new Map(tags.map((t) => [t.id, t]));

    const taskTagPairs: [number, number[]][] = [
        [1,  [3, 6]],
        [2,  [3, 6]],
        [3,  [3, 2]],
        [4,  [4, 2]],
        [5,  [1, 4]],
        // task 6: no tags
        [7,  [6, 3]],
        [8,  [5, 3, 6]],
        [9,  [6]],
        [10, [3, 2]],
        // task 11: no tags
        [12, [1]],
        [13, [2]],
        [14, [4]],
        [15, [5, 4]],
    ];

    let taskTagCount = 0;
    for (const [taskId, tagIds] of taskTagPairs) {
        const task = await taskRepo.findOneByOrFail({ id: taskId });
        task.tags = tagIds.map((tid) => tagMap.get(tid)!);
        await taskRepo.save(task);
        taskTagCount += tagIds.length;
    }
    console.log(`  task_tags:       ${taskTagCount}`);

    /* ------------------------------------------------------------------
     * 7. COMMENTS  (10)
     *    Spread over 6 tasks; 9 of the 15 tasks have zero comments (Q9).
     * ---------------------------------------------------------------- */
    const comments = await commentRepo.save([
        { id: 1,  taskId: 1,  authorId: 2, body: 'Composite PK on the join table looks right to me.' },
        { id: 2,  taskId: 1,  authorId: 3, body: 'Added ON DELETE CASCADE for task_tags as well.' },
        { id: 3,  taskId: 4,  authorId: 1, body: 'Please handle the 401 case before merging.' },
        { id: 4,  taskId: 4,  authorId: 2, body: 'Done - error banner now shows the server message.' },
        { id: 5,  taskId: 4,  authorId: 5, body: 'Small nit: the submit button loses focus on error.' },
        { id: 6,  taskId: 5,  authorId: 1, body: 'Reproduced on staging with 27 rows.' },
        { id: 7,  taskId: 8,  authorId: 1, body: 'Blocked on the maintenance window.' },
        { id: 8,  taskId: 8,  authorId: 4, body: 'Ops booked Saturday 02:00 for the upgrade.' },
        { id: 9,  taskId: 10, authorId: 5, body: 'FCM credentials are in the shared vault.' },
        { id: 10, taskId: 12, authorId: 2, body: 'Release build now uploads dSYMs automatically.' },
    ]);
    console.log(`  comments:        ${comments.length}`);

    /* ------------------------------------------------------------------
     * Fast-forward identity sequences so the next plain INSERT (with no
     * explicit id) does not collide with the seeded rows.
     * ---------------------------------------------------------------- */
    const runner = AppDataSource.createQueryRunner();
    for (const table of ['users', 'projects', 'tasks', 'tags', 'comments']) {
        await runner.query(
            `SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT max(id) FROM "${table}"))`,
        );
    }
    await runner.release();

    console.log('\nSeed complete.');
    await AppDataSource.destroy();
}

seed().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
});
