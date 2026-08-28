/* ---------------------------------------------------------------------
 *  Project  ->  table "projects"
 *
 *  Week-5 columns being reproduced:
 *      id PK, name NOT NULL, owner_id FK to users NOT NULL, created_at
 *
 *  owner_id uses onDelete: 'RESTRICT' (challenge X1) to match Week 5: a
 *  project must never lose its owner, and deleting a person must not
 *  silently destroy their projects. Ownership is transferred explicitly
 *  before a user is removed.
 * ------------------------------------------------------------------- */

import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    ManyToOne,
    OneToMany,
    JoinColumn,
    Check,
} from 'typeorm';

import { User } from './User';
import { ProjectMember } from './ProjectMember';
import { Task } from './Task';

@Entity('projects')
@Check('projects_name_not_blank', `btrim("name") <> ''`)
export class Project {
    @PrimaryGeneratedColumn('identity', {
        name: 'id',
        type: 'int',
        generatedIdentity: 'BY DEFAULT',
        primaryKeyConstraintName: 'projects_pkey',
    })
    id!: number;

    @Column({ name: 'name', type: 'text', nullable: false })
    name!: string;

    /* The @ManyToOne side owns the foreign key column, so owner_id is
       created here - on projects - and not on users. */
    @ManyToOne(() => User, (user) => user.ownedProjects, {
        nullable: false,
        onDelete: 'RESTRICT',
    })
    @JoinColumn({ name: 'owner_id', foreignKeyConstraintName: 'projects_owner_id_fkey' })
    owner!: User;

    /* Exposing the raw FK alongside the relation is convenient for
       queries that only need the id and should not trigger a join.
       `select: false` would hide it; we keep it visible because
       Assignment 2's seed writes it directly. */
    @Column({ name: 'owner_id', type: 'int', nullable: false })
    ownerId!: number;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    /* ---- inverse sides ---- */

    @OneToMany(() => ProjectMember, (membership) => membership.project)
    members!: ProjectMember[];

    @OneToMany(() => Task, (task) => task.project)
    tasks!: Task[];
}
