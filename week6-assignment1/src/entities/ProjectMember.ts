/* ---------------------------------------------------------------------
 *  ProjectMember  ->  table "project_members"      (problem C2)
 *
 *  Week-5 columns being reproduced:
 *      user_id FK to users, project_id FK to projects,
 *      role (enum owner/admin/member/viewer) NOT NULL,
 *      composite PRIMARY KEY (user_id, project_id)
 *
 *  THE POINT OF THIS ENTITY: the primary key is the PAIR. There is no
 *  generated `id` column. That is what states the rule "one role per
 *  user per project" in the schema rather than in application code -
 *  add a surrogate id and the same pair could be inserted twice, and the
 *  rule would be gone.
 *
 *  In TypeORM you express that by putting @PrimaryColumn on both
 *  columns. Each one is a primary key column AND half of a relation.
 *
 *  This is the table Phase 4's role-based access control reads from.
 * ------------------------------------------------------------------- */

import { Entity, PrimaryColumn, Column, ManyToOne, JoinColumn } from 'typeorm';

import { User } from './User';
import { Project } from './Project';

/**
 * The four legal roles. A TypeScript enum rather than a union type,
 * because TypeORM needs a runtime value to build the Postgres enum from
 * (a union type exists only at compile time and would leave the column
 * as plain text - one of the drifts the brief warns about).
 */
export enum ProjectRole {
    OWNER = 'owner',
    ADMIN = 'admin',
    MEMBER = 'member',
    VIEWER = 'viewer',
}

@Entity('project_members')
export class ProjectMember {
    /* Both columns are primary. No @PrimaryGeneratedColumn anywhere in
       this file - that absence is the composite key. */
    @PrimaryColumn({ name: 'user_id', type: 'int', primaryKeyConstraintName: 'project_members_pkey' })
    userId!: number;

    @PrimaryColumn({ name: 'project_id', type: 'int', primaryKeyConstraintName: 'project_members_pkey' })
    projectId!: number;

    /* Enum column, so the DATABASE rejects role = 'boss' - not just the
       TypeScript type, which disappears at runtime. */
    @Column({
        name: 'role',
        type: 'enum',
        enum: ProjectRole,
        enumName: 'project_member_role',
        nullable: false,
    })
    role!: ProjectRole;

    /* Both relations CASCADE (challenge X1): a membership row describes a
       relationship, so it is meaningless once either end is gone. */
    @ManyToOne(() => User, (user) => user.memberships, {
        nullable: false,
        onDelete: 'CASCADE',
    })
    @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'project_members_user_id_fkey' })
    user!: User;

    @ManyToOne(() => Project, (project) => project.members, {
        nullable: false,
        onDelete: 'CASCADE',
    })
    @JoinColumn({ name: 'project_id', foreignKeyConstraintName: 'project_members_project_id_fkey' })
    project!: Project;
}
