/* =====================================================================
 *  CMIT Internship Program - Week 6, Assignment 2: Seed & typed queries
 *  
 *
 *  Every Week-5 SQL query, rewritten as a typed TypeORM function.
 *
 *  Problem -> function mapping (mirrors queries.sql):
 *      W2  -> getTasksByProject          (Q1)
 *      C1  -> countTasksByStatus         (Q2)
 *      C2  -> getUsersWithTaskCounts     (Q3)
 *      C3  -> getTasksByTag (Q4), getOverdueTasks (Q5)
 *      C4  -> getTopUsersByCompleted (Q6),
 *             getProjectsWithNoTasks (Q7),
 *             getAverageTagsPerTask (Q8),
 *             getCommentsPerTask (Q9),
 *             getProjectMembers (Q10)
 *      C5  -> whole module: no `any`, strict TypeScript, npm run typecheck
 *
 *  Challenge:
 *      X1  -> getTopUsersByCompletedWithRank  (Q6b)
 *      X2  -> getProjectMemberCountsByRole    (Q10b)
 *
 *  Acceptance criteria:
 *    - ORM result matches SQL result (same rows, same order)
 *    - count fields are number, not string  (getRawMany returns strings
 *      by default - every count is parseInt'd or cast)
 *    - no `any` type annotations anywhere
 *    - npm run typecheck passes under strict mode
 *
 *  Run:  npx ts-node src/queries.ts
 * ===================================================================== */

import 'reflect-metadata';
import { AppDataSource } from './data-source';
import { Task, TaskStatus } from './entities/Task';
import { User } from './entities/User';
import { Project } from './entities/Project';
import { Comment } from './entities/Comment';

/* =====================================================================
 *  RETURN TYPES
 *  Explicit interfaces so every caller knows exactly what it gets back,
 *  and the compiler enforces the shape.
 * ===================================================================== */

interface StatusCount {
    status: string;
    taskCount: number;
}

interface UserTaskCount {
    userId: number;
    name: string;
    taskCount: number;
}

interface OverdueTask {
    id: number;
    title: string;
    status: string;
    dueDate: string;
    daysOverdue: number;
    assignee: string;
}

interface TopUser {
    userId: number;
    name: string;
    done: number;
}

interface ProjectWithNoTasks {
    id: number;
    name: string;
    owner: string;
}

interface AverageTagsResult {
    avgTagsPerTask: number;
    tasksCounted: number;
    totalTaskTagRows: number;
    tasksWithNoTags: number;
}

interface TaskCommentCount {
    id: number;
    title: string;
    commentCount: number;
}

interface ProjectMemberRow {
    projectId: number;
    project: string;
    userId: number | null;
    member: string | null;
    role: string | null;
}

interface RankedTopUser {
    place: number;
    id: number;
    name: string;
    done: number;
}

interface ProjectRoleCounts {
    projectId: number;
    project: string;
    owners: number;
    admins: number;
    members: number;
    viewers: number;
    totalMembers: number;
}


/* =====================================================================
 *  WARM-UP
 * ===================================================================== */

/* ---------------------------------------------------------------------
 * Q1 / W2. All tasks for one project, ordered by due_date ascending,
 *          with NULL due_dates listed last.
 *
 * Week-5 trap: NULLS LAST must be spelled out.
 * TypeORM's find() `order` option does NOT support NULLS LAST, so we
 * use createQueryBuilder.
 * ------------------------------------------------------------------- */
export async function getTasksByProject(projectId: number): Promise<Task[]> {
    return AppDataSource.getRepository(Task)
        .createQueryBuilder('t')
        .where('t.project_id = :projectId', { projectId })
        .orderBy('t.due_date', 'ASC', 'NULLS LAST')
        .addOrderBy('t.id', 'ASC')
        .getMany();
}


/* ---------------------------------------------------------------------
 * Q2 / C1. The number of tasks in each status.
 *
 * Uses createQueryBuilder because this is an aggregation query, not an
 * entity load. The status is ordered in workflow order (todo ->
 * in_progress -> done) using a CASE expression, matching the Week-5
 * array_position trick.
 *
 * parseInt on count: getRawMany returns every column as a string.
 * The acceptance criteria say count must be a number.
 * ------------------------------------------------------------------- */
export async function countTasksByStatus(): Promise<StatusCount[]> {
    const rows: { status: string; task_count: string }[] =
        await AppDataSource.getRepository(Task)
            .createQueryBuilder('t')
            .select('t.status', 'status')
            .addSelect('COUNT(*)', 'task_count')
            .groupBy('t.status')
            .orderBy(
                `CASE t.status
                     WHEN 'todo' THEN 1
                     WHEN 'in_progress' THEN 2
                     WHEN 'done' THEN 3
                 END`,
            )
            .getRawMany();

    return rows.map((r) => ({
        status: r.status,
        taskCount: parseInt(r.task_count, 10),
    }));
}


/* =====================================================================
 *  CORE
 * ===================================================================== */

/* ---------------------------------------------------------------------
 * Q3 / C2. Every user with the number of tasks assigned to them.
 *          Users with zero tasks must still appear.
 *
 * THE TRAP: INNER JOIN drops zero-task users; count(*) returns 1 for
 * them instead of 0 (the LEFT JOIN produces one row with NULLs).
 * Fix: LEFT JOIN + COUNT(t.id).
 * ------------------------------------------------------------------- */
export async function getUsersWithTaskCounts(): Promise<UserTaskCount[]> {
    const rows: { user_id: string; name: string; task_count: string }[] =
        await AppDataSource.getRepository(User)
            .createQueryBuilder('u')
            .leftJoin(Task, 't', 't.assignee_id = u.id')
            .select('u.id', 'user_id')
            .addSelect('u.name', 'name')
            .addSelect('COUNT(t.id)', 'task_count')
            .groupBy('u.id')
            .addGroupBy('u.name')
            .orderBy('task_count', 'DESC')
            .addOrderBy('u.id', 'ASC')
            .getRawMany();

    return rows.map((r) => ({
        userId: parseInt(r.user_id, 10),
        name: r.name,
        taskCount: parseInt(r.task_count, 10),
    }));
}


/* ---------------------------------------------------------------------
 * Q4 / C3. All tasks that carry a given tag name.
 *
 * INNER JOIN is correct: a task with no tags should not appear in
 * "tasks tagged <X>".
 * ------------------------------------------------------------------- */
export async function getTasksByTag(tagName: string): Promise<Task[]> {
    return AppDataSource.getRepository(Task)
        .createQueryBuilder('t')
        .innerJoin('t.tags', 'g')
        .where('g.name = :tagName', { tagName })
        .orderBy('t.priority', 'DESC')
        .addOrderBy('t.id', 'ASC')
        .getMany();
}


/* ---------------------------------------------------------------------
 * Q5 / C3. All overdue tasks (due_date < today AND status <> 'done'),
 *          with the assignee's name.
 *
 * LEFT JOIN to users: an overdue task with NO assignee is the most
 * urgent row - an INNER JOIN would hide it. coalesce() labels the
 * absent assignee.
 * ------------------------------------------------------------------- */
export async function getOverdueTasks(): Promise<OverdueTask[]> {
    const rows: {
        id: string;
        title: string;
        status: string;
        due_date: string;
        days_overdue: string;
        assignee: string;
    }[] = await AppDataSource.getRepository(Task)
        .createQueryBuilder('t')
        .leftJoin(User, 'u', 'u.id = t.assignee_id')
        .select('t.id', 'id')
        .addSelect('t.title', 'title')
        .addSelect('t.status', 'status')
        .addSelect('t.due_date', 'due_date')
        .addSelect('CURRENT_DATE - t.due_date::date', 'days_overdue')
        .addSelect("COALESCE(u.name, '(unassigned)')", 'assignee')
        .where('t.due_date < CURRENT_DATE')
        .andWhere('t.status <> :done', { done: TaskStatus.DONE })
        .orderBy('t.due_date', 'ASC')
        .addOrderBy('t.id', 'ASC')
        .getRawMany();

    return rows.map((r) => ({
        id: parseInt(r.id, 10),
        title: r.title,
        status: r.status,
        dueDate: r.due_date,
        daysOverdue: parseInt(r.days_overdue, 10),
        assignee: r.assignee,
    }));
}


/* ---------------------------------------------------------------------
 * Q6 / C4. The top N users by number of 'done' tasks.
 *
 * INNER JOIN + WHERE status='done' + LIMIT. A user with 0 done tasks
 * cannot appear, which is the desired behaviour for a leaderboard.
 *
 * KNOWN LIMITATION: LIMIT breaks ties arbitrarily. Q6b fixes this.
 * ------------------------------------------------------------------- */
export async function getTopUsersByCompleted(limit: number): Promise<TopUser[]> {
    const rows: { user_id: string; name: string; done_tasks: string }[] =
        await AppDataSource.getRepository(User)
            .createQueryBuilder('u')
            .innerJoin(Task, 't', 't.assignee_id = u.id')
            .select('u.id', 'user_id')
            .addSelect('u.name', 'name')
            .addSelect('COUNT(t.id)', 'done_tasks')
            .where('t.status = :done', { done: TaskStatus.DONE })
            .groupBy('u.id')
            .addGroupBy('u.name')
            .orderBy('done_tasks', 'DESC')
            .addOrderBy('u.id', 'ASC')
            .limit(limit)
            .getRawMany();

    return rows.map((r) => ({
        userId: parseInt(r.user_id, 10),
        name: r.name,
        done: parseInt(r.done_tasks, 10),
    }));
}


/* ---------------------------------------------------------------------
 * Q7. The projects that have no tasks at all.
 *
 * NOT EXISTS is the clearest way to express an absence.
 * ------------------------------------------------------------------- */
export async function getProjectsWithNoTasks(): Promise<ProjectWithNoTasks[]> {
    const rows: { id: string; name: string; owner: string }[] =
        await AppDataSource.getRepository(Project)
            .createQueryBuilder('p')
            .innerJoin(User, 'u', 'u.id = p.owner_id')
            .select('p.id', 'id')
            .addSelect('p.name', 'name')
            .addSelect('u.name', 'owner')
            .where(
                `NOT EXISTS (
                    SELECT 1 FROM tasks t WHERE t.project_id = p.id
                )`,
            )
            .orderBy('p.id', 'ASC')
            .getRawMany();

    return rows.map((r) => ({
        id: parseInt(r.id, 10),
        name: r.name,
        owner: r.owner,
    }));
}


/* ---------------------------------------------------------------------
 * Q8. The average number of tags per task.
 *
 * THE TRAP: INNER JOIN to task_tags drops untagged tasks, inflating the
 * average. LEFT JOIN + COUNT(tt.tag_id) gives 0 for untagged tasks so
 * the denominator includes all 15.
 * ------------------------------------------------------------------- */
export async function getAverageTagsPerTask(): Promise<AverageTagsResult> {
    const subQuery = AppDataSource.getRepository(Task)
        .createQueryBuilder('t')
        .leftJoin('task_tags', 'tt', 'tt.task_id = t.id')
        .select('t.id', 'id')
        .addSelect('COUNT(tt.tag_id)', 'tag_count')
        .groupBy('t.id');

    const rows: {
        avg_tags_per_task: string;
        tasks_counted: string;
        total_task_tag_rows: string;
        tasks_with_no_tags: string;
    }[] = await AppDataSource.createQueryBuilder()
        .select('ROUND(AVG(per_task.tag_count), 4)', 'avg_tags_per_task')
        .addSelect('COUNT(*)', 'tasks_counted')
        .addSelect('SUM(per_task.tag_count)', 'total_task_tag_rows')
        .addSelect("COUNT(*) FILTER (WHERE per_task.tag_count = 0)", 'tasks_with_no_tags')
        .from('(' + subQuery.getQuery() + ')', 'per_task')
        .getRawMany();

    const r = rows[0];
    return {
        avgTagsPerTask: parseFloat(r.avg_tags_per_task),
        tasksCounted: parseInt(r.tasks_counted, 10),
        totalTaskTagRows: parseInt(r.total_task_tag_rows, 10),
        tasksWithNoTags: parseInt(r.tasks_with_no_tags, 10),
    };
}


/* ---------------------------------------------------------------------
 * Q9. The number of comments per task, highest first.
 *
 * LEFT JOIN so tasks with zero comments show 0, not vanish.
 * count(c.id) not count(*).
 * ------------------------------------------------------------------- */
export async function getCommentsPerTask(): Promise<TaskCommentCount[]> {
    const rows: { id: string; title: string; comment_count: string }[] =
        await AppDataSource.getRepository(Task)
            .createQueryBuilder('t')
            .leftJoin(Comment, 'c', 'c.task_id = t.id')
            .select('t.id', 'id')
            .addSelect('t.title', 'title')
            .addSelect('COUNT(c.id)', 'comment_count')
            .groupBy('t.id')
            .addGroupBy('t.title')
            .orderBy('comment_count', 'DESC')
            .addOrderBy('t.id', 'ASC')
            .getRawMany();

    return rows.map((r) => ({
        id: parseInt(r.id, 10),
        title: r.title,
        commentCount: parseInt(r.comment_count, 10),
    }));
}


/* ---------------------------------------------------------------------
 * Q10. Every project with its members and their roles.
 *
 * LEFT JOIN from projects so a project with no members still appears.
 * Ordered by project, then by role in authority order.
 * ------------------------------------------------------------------- */
export async function getProjectMembers(): Promise<ProjectMemberRow[]> {
    const rows: {
        project_id: string;
        project: string;
        user_id: string | null;
        member: string | null;
        role: string | null;
    }[] = await AppDataSource.getRepository(Project)
        .createQueryBuilder('p')
        .leftJoin('project_members', 'pm', 'pm.project_id = p.id')
        .leftJoin(User, 'u', 'u.id = pm.user_id')
        .select('p.id', 'project_id')
        .addSelect('p.name', 'project')
        .addSelect('u.id', 'user_id')
        .addSelect('u.name', 'member')
        .addSelect('pm.role', 'role')
        .orderBy('p.id', 'ASC')
        .addOrderBy(
            `CASE pm.role
                 WHEN 'owner' THEN 1
                 WHEN 'admin' THEN 2
                 WHEN 'member' THEN 3
                 WHEN 'viewer' THEN 4
             END`,
        )
        .addOrderBy('u.id', 'ASC')
        .getRawMany();

    return rows.map((r) => ({
        projectId: parseInt(r.project_id, 10),
        project: r.project,
        userId: r.user_id != null ? parseInt(r.user_id, 10) : null,
        member: r.member ?? null,
        role: r.role ?? null,
    }));
}


/* =====================================================================
 *  CHALLENGE
 * ===================================================================== */

/* ---------------------------------------------------------------------
 * Q6b / Challenge X1. Q6 rewritten with RANK() so users tied at third
 *       place are all kept.
 *
 * RANK() assigns the same rank to tied rows and skips ranks, so
 * "rank <= 3" means "everyone in the top three places". This seed has a
 * tie at third, so Q6b returns 4 rows where Q6 returns 3.
 * ------------------------------------------------------------------- */
export async function getTopUsersByCompletedWithRank(): Promise<RankedTopUser[]> {
    const inner = AppDataSource.getRepository(User)
        .createQueryBuilder('u')
        .innerJoin(Task, 't', 't.assignee_id = u.id')
        .select('u.id', 'id')
        .addSelect('u.name', 'name')
        .addSelect('COUNT(t.id)', 'done_tasks')
        .addSelect('RANK() OVER (ORDER BY COUNT(t.id) DESC)', 'place')
        .where('t.status = :done', { done: TaskStatus.DONE })
        .groupBy('u.id')
        .addGroupBy('u.name');

    const rows: { place: string; id: string; name: string; done_tasks: string }[] =
        await AppDataSource.createQueryBuilder()
            .select('ranked.place', 'place')
            .addSelect('ranked.id', 'id')
            .addSelect('ranked.name', 'name')
            .addSelect('ranked.done_tasks', 'done_tasks')
            .from('(' + inner.getQuery() + ')', 'ranked')
            .setParameters(inner.getParameters())
            .where('ranked.place <= 3')
            .orderBy('ranked.place', 'ASC')
            .addOrderBy('ranked.id', 'ASC')
            .getRawMany();

    return rows.map((r) => ({
        place: parseInt(r.place, 10),
        id: parseInt(r.id, 10),
        name: r.name,
        done: parseInt(r.done_tasks, 10),
    }));
}


/* ---------------------------------------------------------------------
 * Q10b / Challenge X2. Q10 rewritten so each role is its own column,
 *        with exactly one row per project.
 *
 * The aggregate FILTER clause counts only the rows matching its own
 * condition. LEFT JOIN so a project with no members shows 0.
 * ------------------------------------------------------------------- */
export async function getProjectMemberCountsByRole(): Promise<ProjectRoleCounts[]> {
    const rows: {
        project_id: string;
        project: string;
        owners: string;
        admins: string;
        members: string;
        viewers: string;
        total_members: string;
    }[] = await AppDataSource.getRepository(Project)
        .createQueryBuilder('p')
        .leftJoin('project_members', 'pm', 'pm.project_id = p.id')
        .select('p.id', 'project_id')
        .addSelect('p.name', 'project')
        .addSelect("COUNT(*) FILTER (WHERE pm.role = 'owner')", 'owners')
        .addSelect("COUNT(*) FILTER (WHERE pm.role = 'admin')", 'admins')
        .addSelect("COUNT(*) FILTER (WHERE pm.role = 'member')", 'members')
        .addSelect("COUNT(*) FILTER (WHERE pm.role = 'viewer')", 'viewers')
        .addSelect('COUNT(pm.user_id)', 'total_members')
        .groupBy('p.id')
        .addGroupBy('p.name')
        .orderBy('p.id', 'ASC')
        .getRawMany();

    return rows.map((r) => ({
        projectId: parseInt(r.project_id, 10),
        project: r.project,
        owners: parseInt(r.owners, 10),
        admins: parseInt(r.admins, 10),
        members: parseInt(r.members, 10),
        viewers: parseInt(r.viewers, 10),
        totalMembers: parseInt(r.total_members, 10),
    }));
}


/* =====================================================================
 *  RUNNER - execute and display every query, then disconnect.
 *  Run with:  npx ts-node src/queries.ts
 * ===================================================================== */

async function main(): Promise<void> {
    await AppDataSource.initialize();
    console.log('Connected to database.\n');

    console.log('=== Q1 / W2: Tasks for project 1, by due_date NULLS LAST ===');
    const q1 = await getTasksByProject(1);
    console.table(q1.map((t) => ({
        id: t.id, title: t.title, status: t.status,
        priority: t.priority, dueDate: t.dueDate,
    })));

    console.log('\n=== Q2 / C1: Count of tasks by status ===');
    console.table(await countTasksByStatus());

    console.log('\n=== Q3 / C2: Users with task counts (zero-task users included) ===');
    console.table(await getUsersWithTaskCounts());

    console.log('\n=== Q4 / C3: Tasks tagged "urgent" ===');
    const q4 = await getTasksByTag('urgent');
    console.table(q4.map((t) => ({
        id: t.id, title: t.title, status: t.status, priority: t.priority,
    })));

    console.log('\n=== Q5 / C3: Overdue tasks with assignee ===');
    console.table(await getOverdueTasks());

    console.log('\n=== Q6 / C4: Top 3 users by done tasks ===');
    console.table(await getTopUsersByCompleted(3));

    console.log('\n=== Q7: Projects with no tasks ===');
    console.table(await getProjectsWithNoTasks());

    console.log('\n=== Q8: Average tags per task ===');
    console.log(await getAverageTagsPerTask());

    console.log('\n=== Q9: Comments per task ===');
    console.table(await getCommentsPerTask());

    console.log('\n=== Q10: Project members with roles ===');
    console.table(await getProjectMembers());

    console.log('\n=== Q6b / X1: Top users by done (RANK, ties kept) ===');
    console.table(await getTopUsersByCompletedWithRank());

    console.log('\n=== Q10b / X2: Project member counts pivoted by role ===');
    console.table(await getProjectMemberCountsByRole());

    console.log('\nAll queries executed successfully.');
    await AppDataSource.destroy();
}

main().catch((err) => {
    console.error('Query runner failed:', err);
    process.exit(1);
});
