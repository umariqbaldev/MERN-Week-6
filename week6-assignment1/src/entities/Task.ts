/* ---------------------------------------------------------------------
 *  Task  ->  table "tasks"        (problems W2, C3, C4)
 *
 *  Week-5 columns being reproduced:
 *      id PK, title NOT NULL, description, status (enum), priority int 1-5,
 *      project_id FK to projects NOT NULL, assignee_id FK to users NULL,
 *      due_date, created_at
 *
 *  W2. project is @ManyToOne and Project.tasks is the matching
 *      @OneToMany. Both decorators describe the SAME foreign key, seen
 *      from opposite ends - the @ManyToOne side owns the column, which is
 *      why project_id appears on tasks and no task_id appears on
 *      projects.
 *
 *  W2. assignee is a NULLABLE @ManyToOne. An unassigned task is a real
 *      state, not missing data, and Assignment 2's Q3/Q5 depend on it.
 *      With strictNullChecks the type is `User | null`, so the compiler
 *      forces every caller to handle the absent case.
 *
 *  C4. status is an enum column, so the database rejects
 *      status = 'blocked'. A TypeScript union alone would not - it
 *      disappears at runtime.
 * ------------------------------------------------------------------- */

import {
    Entity,
    Index,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    ManyToOne,
    OneToMany,
    ManyToMany,
    JoinTable,
    JoinColumn,
    Check,
} from 'typeorm';

import { Project } from './Project';
import { User } from './User';
import { Tag } from './Tag';
import { Comment } from './Comment';

/** The three legal task statuses. See ProjectRole for why this is an
 *  enum and not a union type. */
export enum TaskStatus {
    TODO = 'todo',
    IN_PROGRESS = 'in_progress',
    DONE = 'done',
}

@Entity('tasks')
/* ---- Challenge X2: the Week-5 perf.sql indexes, now part of the schema ----
   Declared on the entity so they travel with the code. An index that only
   exists because someone typed CREATE INDEX once by hand is an index the
   next person's database will not have.

   Each one names the query it serves (see Week 5 NOTES.md section 2):
     project_id   A2 Q1/Q7, and the ON DELETE CASCADE from projects
     assignee_id  A2 Q3/Q5/Q6 - the most selective of the four
     status       A2 Q2/Q5/Q6 - low cardinality, the weakest of the set
     due_date     A2 Q1 sort and Q5 range filter
   task_tags needs no explicit index: TypeORM already creates one per
   join column, which is more than Week 5's schema.sql had. */
@Index('idx_tasks_project_id',  ['projectId'])
@Index('idx_tasks_assignee_id', ['assigneeId'])
@Index('idx_tasks_status',      ['status'])
@Index('idx_tasks_due_date',    ['dueDate'])
/* priority is 1..5. An enum would be wrong here - the values are ordered
   integers you compare and sort, not labels - so it stays a CHECK, the
   same as Week 5. */
@Check('tasks_priority_check', `"priority" BETWEEN 1 AND 5`)
@Check('tasks_title_not_blank', `btrim("title") <> ''`)
export class Task {
    @PrimaryGeneratedColumn('identity', {
        name: 'id',
        type: 'int',
        generatedIdentity: 'BY DEFAULT',
        primaryKeyConstraintName: 'tasks_pkey',
    })
    id!: number;

    @Column({ name: 'title', type: 'text', nullable: false })
    title!: string;

    /* Nullable on purpose: a task may genuinely have no description.
       Challenge X3 changes this and discusses why that migration is the
       dangerous kind. */
    @Column({ name: 'description', type: 'text', nullable: true })
    description!: string | null;

    @Column({
        name: 'status',
        type: 'enum',
        enum: TaskStatus,
        enumName: 'task_status',
        nullable: false,
        default: TaskStatus.TODO,
    })
    status!: TaskStatus;

    @Column({ name: 'priority', type: 'int', nullable: false, default: 3 })
    priority!: number;

    /* CASCADE (X1): a task cannot exist outside a project, which is what
       nullable: false already says - so cascade is the only
       self-consistent action. Deleting a project deletes its tasks. */
    @ManyToOne(() => Project, (project) => project.tasks, {
        nullable: false,
        onDelete: 'CASCADE',
    })
    @JoinColumn({ name: 'project_id', foreignKeyConstraintName: 'tasks_project_id_fkey' })
    project!: Project;

    @Column({ name: 'project_id', type: 'int', nullable: false })
    projectId!: number;

    /* SET NULL (X1): the work outlives the worker. CASCADE here would
       delete a departing employee's tasks - data loss disguised as
       tidiness. This is exactly why the column is nullable. */
    @ManyToOne(() => User, (user) => user.assignedTasks, {
        nullable: true,
        onDelete: 'SET NULL',
    })
    @JoinColumn({ name: 'assignee_id', foreignKeyConstraintName: 'tasks_assignee_id_fkey' })
    assignee!: User | null;

    @Column({ name: 'assignee_id', type: 'int', nullable: true })
    assigneeId!: number | null;

    /* A deadline is a calendar day, not an instant - so DATE, not
       TIMESTAMPTZ. It also keeps Assignment 2's overdue query
       (due_date < CURRENT_DATE) free of timezone edge cases. */
    @Column({ name: 'due_date', type: 'date', nullable: true })
    dueDate!: string | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    /* ---- C3: the many-to-many, owned by THIS side ----
       Only the owning side declares @JoinTable. Put it on both sides and
       TypeORM creates two join tables, and you do not notice until the
       data is wrong. Task was chosen as the owner because tasks are what
       the application edits; Tag carries the plain inverse @ManyToMany.

       Both foreign keys CASCADE and the pair is the primary key, which
       reproduces Week 5's task_tags exactly. */
    @ManyToMany(() => Tag, (tag) => tag.tasks, {
        /* READ THE GENERATED SQL. Without these two options TypeORM emits
           `ON DELETE NO ACTION` for the tag_id foreign key, which silently
           differs from Week 5's ON DELETE CASCADE: deleting a tag would
           then fail instead of un-tagging. The relation options are what
           the join table's foreign keys inherit. */
        onDelete: 'CASCADE',
    })
    @JoinTable({
        name: 'task_tags',
        joinColumn: {
            name: 'task_id',
            referencedColumnName: 'id',
            foreignKeyConstraintName: 'task_tags_task_id_fkey',
        },
        inverseJoinColumn: {
            name: 'tag_id',
            referencedColumnName: 'id',
            foreignKeyConstraintName: 'task_tags_tag_id_fkey',
        },
    })
    tags!: Tag[];

    @OneToMany(() => Comment, (comment) => comment.task)
    comments!: Comment[];
}
