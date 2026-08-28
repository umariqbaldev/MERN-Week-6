# Assignment 3 — NOTES.md

## C2. The N+1 Problem: Before and After

### What is the N+1 problem?

When you list N tasks and then load a relation (e.g. the assignee) for each
task individually, the ORM fires **1 + N queries**: one `SELECT` to list
the tasks, then one `SELECT` per task to fetch its assignee. On 15 tasks
that is 16 queries. The extra 15 are invisible unless you turn on query
logging — the code looks like a single `find()` call, and the result is
correct, so nothing feels wrong until you check the log.

### Before (naive — N+1)

```
Approach:  taskRepo.find()  then  for (task of tasks) { findOne({ relations: ['assignee'] }) }
Seed:      15 tasks
Queries:   16  (1 list + 15 per-task)
```

The log shows:

```
query: SELECT ... FROM tasks ...                  -- 1
query: SELECT ... FROM tasks ... JOIN users ... WHERE id = 1   -- +1
query: SELECT ... FROM tasks ... JOIN users ... WHERE id = 2   -- +1
...  (13 more)
```

### After (fixed — single join)

```
Approach:  createQueryBuilder('t')
             .leftJoinAndSelect('t.project', 'project')
             .leftJoinAndSelect('t.assignee', 'assignee')
             .leftJoinAndSelect('t.tags', 'tags')
             .getMany()
Seed:      15 tasks
Queries:   1
```

The log shows:

```
query: SELECT t.*, project.*, assignee.*, tags.*
       FROM tasks t
       LEFT JOIN projects project ON project.id = t.project_id
       LEFT JOIN users assignee ON assignee.id = t.assignee_id
       LEFT JOIN task_tags tt ON tt.task_id = t.id
       LEFT JOIN tags tags ON tags.id = tt.tag_id
       ORDER BY t.id ASC
```

### Why it matters

On 15 rows the wall-clock difference is negligible. On 500 rows (see X1
below) the naive version fires **501 queries** while the fixed version fires
**1**. Each query has a round-trip cost — even on localhost that is ~0.5 ms
per query, so the naive version wastes ~250 ms in pure round-trip overhead.
On a remote database with 2 ms latency the waste is over a second, and it
grows linearly with the number of rows.

---

## X1. Large Seed Proof

To make the difference undeniable, 500 extra tasks were generated in a loop
and both approaches were run on the combined set (~515 tasks total).

```
Naive on 515 tasks:   516 queries   (1 + 515)
Fixed on 515 tasks:     1 query
```

The ratio is 516:1. On a real application with thousands of rows served
over a network, this is the difference between a 200 ms response and a
multi-second one.

---

## X2. Three Ways to Load Related Data

### 1. `find({ relations: [...] })`

```typescript
await taskRepo.find({
  relations: ['project', 'assignee', 'tags', 'comments'],
  order: { id: 'ASC' },
});
```

**SQL produced:** TypeORM generates one or more `SELECT` statements with
`LEFT JOIN` clauses. For simple `@ManyToOne` relations (project, assignee)
it produces a single joined query. For collection relations (`@OneToMany`,
`@ManyToMany`) it may split into separate queries — one per collection
relation — to avoid the Cartesian-product problem where joining two
collections multiplies rows.

**Query count:** Typically 2–3 queries (one for the base + ManyToOne joins,
one per collection relation).

**When to use:** This is the simplest API. Use it when you need the full
related entities and don't need fine-grained control over which columns are
selected or how the join is structured. Best for straightforward entity
loading where TypeORM's automatic query splitting is acceptable.

### 2. `createQueryBuilder().leftJoinAndSelect()`

```typescript
await taskRepo.createQueryBuilder('t')
  .leftJoinAndSelect('t.project', 'project')
  .leftJoinAndSelect('t.assignee', 'assignee')
  .leftJoinAndSelect('t.tags', 'tags')
  .leftJoinAndSelect('t.comments', 'comments')
  .orderBy('t.id', 'ASC')
  .getMany();
```

**SQL produced:** One `SELECT` with explicit `LEFT JOIN` clauses for every
relation, all in a single query. TypeORM maps the flat joined rows back
into nested entity objects.

```sql
SELECT t.*, project.*, assignee.*, tags.*, comments.*
FROM tasks t
LEFT JOIN projects project ON project.id = t.project_id
LEFT JOIN users assignee ON assignee.id = t.assignee_id
LEFT JOIN task_tags tt ON tt.task_id = t.id
LEFT JOIN tags tags ON tags.id = tt.tag_id
LEFT JOIN comments comments ON comments.task_id = t.id
ORDER BY t.id ASC
```

**Query count:** 1 query always.

**When to use:** When you need full control — adding WHERE clauses that
span relations, custom ordering, or guaranteeing exactly one query. This is
the tool for fixing an N+1 problem. The tradeoff: joining two collection
relations (`tags` + `comments`) produces a Cartesian product in the raw SQL
(a task with 3 tags and 2 comments becomes 6 rows), so use it carefully
when multiple collections are large.

### 3. `loadRelationCountAndMap()`

```typescript
await taskRepo.createQueryBuilder('t')
  .loadRelationCountAndMap('t.commentCount', 't.comments')
  .orderBy('t.id', 'ASC')
  .getMany();
```

**SQL produced:** One `SELECT` that adds a correlated subquery (or a
joined aggregate) for the count, without loading the full related entities:

```sql
SELECT t.*,
       (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS t_commentCount
FROM tasks t
ORDER BY t.id ASC
```

**Query count:** 1 query.

**When to use:** When you need a **count** (or other aggregate) of a
relation, not the actual entities. "Number of comments per task" is the
classic case — you want the number, not the comment text. It avoids both
the N+1 problem AND the Cartesian-product problem, because no collection
join is involved. The result is a scalar mapped onto the entity, not a
nested array.

### Summary Table

| Strategy                  | Queries | Loads entities? | Loads counts? | Best for                        |
|---------------------------|---------|-----------------|---------------|---------------------------------|
| `find({ relations })`    | 2–3     | Yes             | No            | Simple entity loading           |
| `leftJoinAndSelect`      | 1       | Yes             | No            | Full control, fixing N+1        |
| `loadRelationCountAndMap` | 1       | No (count only) | Yes           | Aggregates without entity load  |

---

## X3. Cursor-Based Pagination

### Why cursors beat OFFSET

`OFFSET n` tells the database to read and discard the first n rows before
returning the page. On page 10,000 of a large table it walks 50,000 rows
just to throw them away. The query plan shows a growing `Offset:` that
tracks the page number.

Cursor pagination replaces OFFSET with a WHERE clause:

```sql
WHERE id > :lastId ORDER BY id LIMIT :pageSize
```

The database jumps straight to the right place via the primary-key index —
no rows are scanned and discarded. The query plan shows no offset at all,
and page 10,000 is as fast as page 1.

### Tradeoff

Cursor pagination does not support "jump to page N" — the caller must
page forward sequentially, passing back the `lastId` from each response.
This is perfect for infinite-scroll UIs but not for "page 4 of 12" controls.
Use OFFSET pagination (W1) when the UI needs random page access, and cursor
pagination (X3) when the data set is large and the UI scrolls forward.
