/* ---------------------------------------------------------------------
 *  Comment  ->  table "comments"        (problem C3, both relations)
 *
 *  Week-5 columns being reproduced:
 *      id PK, task_id FK to tasks NOT NULL, author_id FK to users NOT NULL,
 *      body NOT NULL, created_at
 *
 *  Two @ManyToOne relations, two foreign key columns on this table, and
 *  deliberately DIFFERENT ON DELETE behaviour on each (challenge X1):
 *
 *    task   -> CASCADE   a comment on a deleted task is orphaned noise
 *    author -> RESTRICT  authored history must not vanish silently; a
 *                        departing user is handled explicitly (anonymise
 *                        or delete their comments first), the same
 *                        discipline as projects.owner_id
 *
 *  The RESTRICT is the interesting one: it means "delete a user" is a
 *  small procedure rather than a single statement. That is the honest
 *  shape of the requirement, and putting it in the schema means no
 *  future API route can get it wrong.
 * ------------------------------------------------------------------- */

import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    ManyToOne,
    JoinColumn,
    Check,
} from 'typeorm';

import { Task } from './Task';
import { User } from './User';

@Entity('comments')
@Check('comments_body_not_blank', `btrim("body") <> ''`)
export class Comment {
    @PrimaryGeneratedColumn('identity', {
        name: 'id',
        type: 'int',
        generatedIdentity: 'BY DEFAULT',
        primaryKeyConstraintName: 'comments_pkey',
    })
    id!: number;

    @ManyToOne(() => Task, (task) => task.comments, {
        nullable: false,
        onDelete: 'CASCADE',
    })
    @JoinColumn({ name: 'task_id', foreignKeyConstraintName: 'comments_task_id_fkey' })
    task!: Task;

    @Column({ name: 'task_id', type: 'int', nullable: false })
    taskId!: number;

    @ManyToOne(() => User, (user) => user.comments, {
        nullable: false,
        onDelete: 'RESTRICT',
    })
    @JoinColumn({ name: 'author_id', foreignKeyConstraintName: 'comments_author_id_fkey' })
    author!: User;

    @Column({ name: 'author_id', type: 'int', nullable: false })
    authorId!: number;

    @Column({ name: 'body', type: 'text', nullable: false })
    body!: string;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;
}
