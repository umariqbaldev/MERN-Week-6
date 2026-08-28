/* =====================================================================
 *  CMIT Internship Program - Week 6, Assignment 3
 *  File: src/advanced-queries.ts
 *
 *  Advanced queries & the N+1 problem.
 *
 *  Problem -> function mapping:
 *      W1  -> listTasks              (pagination with take/skip)
 *      W2  -> naiveLoadWithRelations (demonstrate the N+1 problem)
 *      C1  -> loadTasksWithRelations (single-query join load)
 *      C2  -> demonstrateNPlusOneFix (before/after query counts)
 *      C3  -> listTasksWithTags      (pagination + many-to-many join)
 *      X1  -> largeSeedNPlusOneProof (prove fix at ~500 tasks)
 *      X2  -> compareLoadingStrategies (relations vs leftJoinAndSelect
 *                                       vs subquery count)
 *      X3  -> listTasksByCursor      (cursor-based pagination)
 *
 *  Run:  npx ts-node src/advanced-queries.ts
 * ===================================================================== */

import 'reflect-metadata';
import { AppDataSource } from './data-source';
import { Task, TaskStatus } from './entities/Task';

/* =====================================================================
 *  RETURN TYPES
 * ===================================================================== */

interface PaginatedTasks {
    items: Task[];
    total: number;
    page: number;
}

interface CursorPaginatedTasks {
    items: Task[];
    total: number;
    lastId: number | null;
    hasMore: boolean;
}

interface QueryCount {
    label: string;
    count: number;
}


/* =====================================================================
 *  HELPERS
 * ===================================================================== */

/**
 * Count SELECT queries fired during a callback by temporarily
 * installing a counting logger on the DataSource. TypeORM logs every
 * query through its Logger interface; we swap the logger, run the
 * callback, count, and restore.
 */
async function countQueries(fn: () => Promise<void>): Promise<number> {
    let selectCount = 0;

    const countingLogger = {
        logQuery(query: string) {
            if (query.trimStart().toUpperCase().startsWith('SELECT')) {
                selectCount++;
            }
        },
        logQueryError() { /* no-op */ },
        logQuerySlow() { /* no-op */ },
        logSchemaBuild() { /* no-op */ },
        logMigration() { /* no-op */ },
        log() { /* no-op */ },
    };

    /* Swap the logger and enable logging so TypeORM calls it. Cast
       through `unknown` because DataSource's index signature doesn't
       match Record<string, unknown> directly. */
    const ds = AppDataSource as unknown as Record<string, unknown>;
    const opts = AppDataSource.options as unknown as Record<string, unknown>;

    const origLogger = ds['logger'];
    const origLogging = opts['logging'];

    ds['logger'] = countingLogger;
    opts['logging'] = true;

    try {
        await fn();
    } finally {
        ds['logger'] = origLogger;
        opts['logging'] = origLogging;
    }

    return selectCount;
}


/* =====================================================================
 *  WARM-UP
 * ===================================================================== */

/* ---------------------------------------------------------------------
 * W1. listTasks - paginate through the tasks table.
 *
 * Uses `take` and `skip` with `getManyAndCount()`, which returns BOTH
 * the page of entities AND the total count of matching rows in a
 * single call. `total` is the count of ALL tasks, not just the page.
 *
 * WHY getManyAndCount: returning `total` alongside the page is the
 * single most common pagination requirement, and it breaks every
 * "page 4 of 12" control built on top of it if you return pageSize
 * instead.
 * ------------------------------------------------------------------- */
export async function listTasks(
    { page, pageSize }: { page: number; pageSize: number },
): Promise<PaginatedTasks> {
    const [items, total] = await AppDataSource.getRepository(Task)
        .createQueryBuilder('t')
        .orderBy('t.id', 'ASC')
        .skip((page - 1) * pageSize)
        .take(pageSize)
        .getManyAndCount();

    return { items, total, page };
}


/* ---------------------------------------------------------------------
 * W2. naiveLoadWithRelations - the N+1 problem, demonstrated.
 *
 * Step 1: list all tasks (1 query).
 * Step 2: for each task, load the assignee relation (N queries).
 *
 * Total: 1 + N queries. On 15 tasks that is 16 queries. On 500 tasks
 * it is 501. The query log makes it undeniable.
 * ------------------------------------------------------------------- */
export async function naiveLoadWithRelations(): Promise<{
    tasks: Task[];
    queryCount: number;
}> {
    const taskRepo = AppDataSource.getRepository(Task);

    const queryCount = await countQueries(async () => {
        // 1 query: list all tasks
        const tasks = await taskRepo.find({ order: { id: 'ASC' } });

        // N queries: load the assignee for each task one by one
        for (const task of tasks) {
            const fullTask = await taskRepo.findOne({
                where: { id: task.id },
                relations: { assignee: true },
            });
            if (fullTask) {
                task.assignee = fullTask.assignee;
            }
        }
    });

    // Re-fetch cleanly for return
    const tasks = await taskRepo.find({ order: { id: 'ASC' } });
    return { tasks, queryCount };
}


/* =====================================================================
 *  CORE
 * ===================================================================== */

/* ---------------------------------------------------------------------
 * C1. loadTasksWithRelations - load tasks with project, assignee, and
 *     tags in a SINGLE query using leftJoinAndSelect.
 *
 * THREE joins, ONE query. Every returned task has:
 *   - task.project    (Project entity)
 *   - task.assignee   (User entity or null)
 *   - task.tags       (Tag[] array)
 *
 * leftJoinAndSelect is used (not innerJoin) because:
 *   - assignee can be NULL (unassigned tasks must not disappear)
 *   - tags can be empty (untagged tasks must not disappear)
 *   - project is NOT NULL, so left vs inner is the same, but left
 *     keeps the pattern consistent and future-proof
 * ------------------------------------------------------------------- */
export async function loadTasksWithRelations(): Promise<Task[]> {
    return AppDataSource.getRepository(Task)
        .createQueryBuilder('t')
        .leftJoinAndSelect('t.project', 'project')
        .leftJoinAndSelect('t.assignee', 'assignee')
        .leftJoinAndSelect('t.tags', 'tags')
        .orderBy('t.id', 'ASC')
        .getMany();
}


/* ---------------------------------------------------------------------
 * C2. demonstrateNPlusOneFix - run the naive version and the fixed
 *     version, return the query counts for both.
 *
 * The naive version fires 1 + N queries (one list + one per task).
 * The fixed version fires 1 query (a single SELECT with JOINs).
 *
 * These two numbers go into NOTES.md as the proof.
 * ------------------------------------------------------------------- */
export async function demonstrateNPlusOneFix(): Promise<{
    naive: QueryCount;
    fixed: QueryCount;
}> {
    const taskRepo = AppDataSource.getRepository(Task);

    // --- Naive: 1 + N ---
    const naiveCount = await countQueries(async () => {
        const tasks = await taskRepo.find({ order: { id: 'ASC' } });
        for (const task of tasks) {
            await taskRepo.findOne({
                where: { id: task.id },
                relations: { assignee: true },
            });
        }
    });

    // --- Fixed: 1 query with joins ---
    const fixedCount = await countQueries(async () => {
        await AppDataSource.getRepository(Task)
            .createQueryBuilder('t')
            .leftJoinAndSelect('t.project', 'project')
            .leftJoinAndSelect('t.assignee', 'assignee')
            .leftJoinAndSelect('t.tags', 'tags')
            .orderBy('t.id', 'ASC')
            .getMany();
    });

    return {
        naive: { label: 'Naive (1 + N)', count: naiveCount },
        fixed: { label: 'Fixed (leftJoinAndSelect)', count: fixedCount },
    };
}


/* ---------------------------------------------------------------------
 * C3. listTasksWithTags - paginate tasks with the tags many-to-many
 *     join, and confirm `total` is still correct.
 *
 * THE TRAP: joining a collection multiplies rows. A task with 3 tags
 * becomes 3 rows in the result, so a naive COUNT(*) over the joined
 * result returns far more than the number of tasks. TypeORM's
 * getManyAndCount handles this correctly — it runs TWO queries on
 * purpose:
 *   1. A SELECT with the JOIN + LIMIT/OFFSET for the page items
 *   2. A separate COUNT(DISTINCT t.id) for the true total
 *
 * This is not a bug. It is the only way to get both a correct page
 * AND a correct count when a collection join multiplies rows.
 * ------------------------------------------------------------------- */
export async function listTasksWithTags(
    { page, pageSize }: { page: number; pageSize: number },
): Promise<PaginatedTasks> {
    const [items, total] = await AppDataSource.getRepository(Task)
        .createQueryBuilder('t')
        .leftJoinAndSelect('t.tags', 'tags')
        .orderBy('t.id', 'ASC')
        .skip((page - 1) * pageSize)
        .take(pageSize)
        .getManyAndCount();

    return { items, total, page };
}


/* =====================================================================
 *  CHALLENGE
 * ===================================================================== */

/* ---------------------------------------------------------------------
 * X1. largeSeedNPlusOneProof - generate ~500 extra tasks, then run
 *     both naive and fixed loads to prove the difference at scale.
 *
 * With ~515 tasks:
 *   Naive:  ~516 queries (1 list + 515 per-task)
 *   Fixed:  1 query
 *
 * Both numbers go into NOTES.md.
 * ------------------------------------------------------------------- */
export async function largeSeedNPlusOneProof(): Promise<{
    taskCount: number;
    naive: QueryCount;
    fixed: QueryCount;
}> {
    const taskRepo = AppDataSource.getRepository(Task);

    // Generate 500 extra tasks (bulk insert for speed)
    const bulkTasks: Partial<Task>[] = [];
    for (let i = 0; i < 500; i++) {
        bulkTasks.push({
            title: `Generated task ${i + 1}`,
            description: 'Auto-generated for N+1 proof.',
            status: TaskStatus.TODO,
            priority: (i % 5) + 1,
            projectId: (i % 2) + 1,   // alternate between project 1 and 2
            assigneeId: (i % 5) + 1,  // rotate through users 1-5
        });
    }
    await taskRepo.save(bulkTasks);

    const totalTasks = await taskRepo.count();

    // --- Naive: 1 + N ---
    const naiveCount = await countQueries(async () => {
        const tasks = await taskRepo.find({ order: { id: 'ASC' } });
        for (const task of tasks) {
            await taskRepo.findOne({
                where: { id: task.id },
                relations: { assignee: true },
            });
        }
    });

    // --- Fixed: 1 query ---
    const fixedCount = await countQueries(async () => {
        await AppDataSource.getRepository(Task)
            .createQueryBuilder('t')
            .leftJoinAndSelect('t.project', 'project')
            .leftJoinAndSelect('t.assignee', 'assignee')
            .leftJoinAndSelect('t.tags', 'tags')
            .orderBy('t.id', 'ASC')
            .getMany();
    });

    // Clean up the generated tasks (keep the original 15 seed tasks)
    await taskRepo
        .createQueryBuilder()
        .delete()
        .from(Task)
        .where('id > :maxSeed', { maxSeed: 15 })
        .execute();

    return {
        taskCount: totalTasks,
        naive: { label: `Naive on ${totalTasks} tasks`, count: naiveCount },
        fixed: { label: `Fixed on ${totalTasks} tasks`, count: fixedCount },
    };
}


/* ---------------------------------------------------------------------
 * X2. compareLoadingStrategies - compare three ways of loading related
 *     data and document the SQL each produces.
 *
 *   1. `relations` option (find with { relations: { ... } })
 *   2. `leftJoinAndSelect` on createQueryBuilder
 *   3. Subquery count via createQueryBuilder + addSelect (the manual
 *      equivalent of loadRelationCountAndMap)
 *
 * Each approach is run, and the query count is recorded. The SQL
 * analysis goes into NOTES.md.
 * ------------------------------------------------------------------- */
export async function compareLoadingStrategies(): Promise<{
    relationsOption: QueryCount;
    leftJoinAndSelect: QueryCount;
    subqueryCount: QueryCount;
}> {
    const taskRepo = AppDataSource.getRepository(Task);

    // Strategy 1: `relations` option
    const relCount = await countQueries(async () => {
        await taskRepo.find({
            relations: { project: true, assignee: true, tags: true, comments: true },
            order: { id: 'ASC' },
        });
    });

    // Strategy 2: leftJoinAndSelect
    const joinCount = await countQueries(async () => {
        await taskRepo.createQueryBuilder('t')
            .leftJoinAndSelect('t.project', 'project')
            .leftJoinAndSelect('t.assignee', 'assignee')
            .leftJoinAndSelect('t.tags', 'tags')
            .leftJoinAndSelect('t.comments', 'comments')
            .orderBy('t.id', 'ASC')
            .getMany();
    });

    // Strategy 3: Subquery count (count comments per task without
    // loading the comment entities — the manual equivalent of the
    // deprecated loadRelationCountAndMap)
    const subCount = await countQueries(async () => {
        await taskRepo.createQueryBuilder('t')
            .addSelect(
                (sub) => sub
                    .select('COUNT(c.id)')
                    .from('comments', 'c')
                    .where('c.task_id = t.id'),
                'commentCount',
            )
            .orderBy('t.id', 'ASC')
            .getRawMany();
    });

    return {
        relationsOption: { label: 'find({ relations })', count: relCount },
        leftJoinAndSelect: { label: 'leftJoinAndSelect', count: joinCount },
        subqueryCount: { label: 'subquery count', count: subCount },
    };
}


/* ---------------------------------------------------------------------
 * X3. listTasksByCursor - cursor-based pagination.
 *
 * Instead of OFFSET (which walks and discards every skipped row),
 * cursor pagination uses:
 *     WHERE id > :lastId ORDER BY id LIMIT :pageSize
 *
 * This is O(1) per page regardless of how deep you are. The caller
 * passes `lastId: 0` (or null) for page 1, and then passes back the
 * `lastId` from each response to get the next page.
 *
 * Returns `hasMore: true` when there are more pages to fetch.
 * ------------------------------------------------------------------- */
export async function listTasksByCursor(
    { lastId, pageSize }: { lastId: number | null; pageSize: number },
): Promise<CursorPaginatedTasks> {
    const qb = AppDataSource.getRepository(Task)
        .createQueryBuilder('t')
        .orderBy('t.id', 'ASC')
        .limit(pageSize + 1);    // fetch one extra to detect hasMore

    if (lastId !== null && lastId > 0) {
        qb.where('t.id > :lastId', { lastId });
    }

    const rows = await qb.getMany();

    // If we got pageSize+1 rows, there is another page
    const hasMore = rows.length > pageSize;
    const items = hasMore ? rows.slice(0, pageSize) : rows;
    const newLastId = items.length > 0 ? items[items.length - 1].id : null;

    // Total count (separate query, same as offset pagination)
    const total = await AppDataSource.getRepository(Task).count();

    return {
        items,
        total,
        lastId: newLastId,
        hasMore,
    };
}


/* =====================================================================
 *  RUNNER - execute and display every function, then disconnect.
 *  Run with:  npx ts-node src/advanced-queries.ts
 * ===================================================================== */

async function main(): Promise<void> {
    await AppDataSource.initialize();
    console.log('Connected to database.\n');

    // --- W1: Pagination ---
    console.log('=== W1: listTasks - Pagination ===');
    const page1 = await listTasks({ page: 1, pageSize: 5 });
    console.log(`Page 1: ${page1.items.length} items, total: ${page1.total}`);
    console.table(page1.items.map((t) => ({ id: t.id, title: t.title })));

    const page2 = await listTasks({ page: 2, pageSize: 5 });
    console.log(`Page 2: ${page2.items.length} items, total: ${page2.total}`);
    console.table(page2.items.map((t) => ({ id: t.id, title: t.title })));

    const page3 = await listTasks({ page: 3, pageSize: 5 });
    console.log(`Page 3: ${page3.items.length} items, total: ${page3.total}`);
    console.table(page3.items.map((t) => ({ id: t.id, title: t.title })));

    // --- W2: Naive N+1 ---
    console.log('\n=== W2: Naive relation loading (N+1 problem) ===');
    const naive = await naiveLoadWithRelations();
    console.log(`Tasks: ${naive.tasks.length}, Queries fired: ${naive.queryCount}`);
    console.log(`Expected: 1 + ${naive.tasks.length} = ${1 + naive.tasks.length} queries\n`);

    // --- C1: Single-query join load ---
    console.log('=== C1: loadTasksWithRelations (single query) ===');
    const joined = await loadTasksWithRelations();
    console.table(joined.map((t) => ({
        id: t.id,
        title: t.title,
        project: t.project?.name ?? '(none)',
        assignee: t.assignee?.name ?? '(unassigned)',
        tags: t.tags?.map((tag) => tag.name).join(', ') || '(none)',
    })));

    // --- C2: N+1 fix demonstration ---
    console.log('\n=== C2: N+1 Fix - Before & After ===');
    const fix = await demonstrateNPlusOneFix();
    console.log(`${fix.naive.label}: ${fix.naive.count} queries`);
    console.log(`${fix.fixed.label}: ${fix.fixed.count} queries`);
    console.log(`Reduction: ${fix.naive.count} -> ${fix.fixed.count}\n`);

    // --- C3: Pagination with tags ---
    console.log('=== C3: listTasksWithTags - Pagination + many-to-many ===');
    const tp1 = await listTasksWithTags({ page: 1, pageSize: 5 });
    console.log(`Page 1: ${tp1.items.length} items, total: ${tp1.total}`);
    console.table(tp1.items.map((t) => ({
        id: t.id,
        title: t.title,
        tags: t.tags?.map((tag) => tag.name).join(', ') || '(none)',
    })));

    const tp2 = await listTasksWithTags({ page: 2, pageSize: 5 });
    console.log(`Page 2: ${tp2.items.length} items, total: ${tp2.total}`);
    console.table(tp2.items.map((t) => ({
        id: t.id,
        title: t.title,
        tags: t.tags?.map((tag) => tag.name).join(', ') || '(none)',
    })));

    // --- X1: Large seed proof ---
    console.log('\n=== X1: Large Seed N+1 Proof (~500 tasks) ===');
    const proof = await largeSeedNPlusOneProof();
    console.log(`Total tasks during test: ${proof.taskCount}`);
    console.log(`${proof.naive.label}: ${proof.naive.count} queries`);
    console.log(`${proof.fixed.label}: ${proof.fixed.count} queries\n`);

    // --- X2: Compare loading strategies ---
    console.log('=== X2: Compare Loading Strategies ===');
    const strategies = await compareLoadingStrategies();
    console.log(`${strategies.relationsOption.label}: ${strategies.relationsOption.count} queries`);
    console.log(`${strategies.leftJoinAndSelect.label}: ${strategies.leftJoinAndSelect.count} queries`);
    console.log(`${strategies.subqueryCount.label}: ${strategies.subqueryCount.count} queries\n`);

    // --- X3: Cursor-based pagination ---
    console.log('=== X3: Cursor-based Pagination ===');
    let cursor: number | null = null;
    let pageNum = 1;
    const allIds: number[] = [];

    // eslint-disable-next-line no-constant-condition
    while (true) {
        const result = await listTasksByCursor({ lastId: cursor, pageSize: 5 });
        const ids = result.items.map((t) => t.id);
        allIds.push(...ids);
        console.log(
            `Cursor page ${pageNum}: ids [${ids.join(', ')}], ` +
            `lastId: ${result.lastId}, hasMore: ${result.hasMore}, total: ${result.total}`,
        );

        if (!result.hasMore) break;
        cursor = result.lastId;
        pageNum++;
    }

    // Verify: no duplicates, no gaps
    const unique = new Set(allIds);
    console.log(`\nCursor paging traversed ${allIds.length} tasks, ${unique.size} unique.`);
    console.log(`No duplicates: ${allIds.length === unique.size}`);
    console.log(`All tasks covered: ${unique.size === (await AppDataSource.getRepository(Task).count())}`);

    console.log('\nAll advanced queries executed successfully.');
    await AppDataSource.destroy();
}

main().catch((err) => {
    console.error('Advanced queries failed:', err);
    process.exit(1);
});
