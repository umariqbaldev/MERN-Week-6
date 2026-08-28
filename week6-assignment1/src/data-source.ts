/* =====================================================================
 *  CMIT Internship Program - Week 6, Assignment 1  (problem W1)
 *  File: src/data-source.ts
 *
 *  The single DataSource for the whole project. Two rules are set here
 *  and they hold for the rest of the program:
 *
 *    1. Connection details come from .env, never from source. Nothing in
 *       src/ contains a host, a password or a database name, which is
 *       verifiable with:  grep -rn "password" src/
 *
 *    2. synchronize is false. With it on, TypeORM silently ALTERs your
 *       database to match your classes on every boot - convenient on day
 *       one, and a way to lose a production column on day one hundred.
 *       The schema only ever changes through a migration that was
 *       generated, read, and committed.
 * ===================================================================== */

import 'reflect-metadata';
import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';

import { User } from './entities/User';
import { Project } from './entities/Project';
import { ProjectMember } from './entities/ProjectMember';
import { Task } from './entities/Task';
import { Tag } from './entities/Tag';
import { Comment } from './entities/Comment';

dotenv.config();

/**
 * Read a required environment variable, or fail immediately.
 *
 * Deliberately no default value. A default host of 'localhost' looks
 * helpful right up to the moment a misconfigured deployment quietly
 * connects to the wrong database and starts writing to it. Failing at
 * startup with the name of the missing variable is the cheaper outcome.
 */
function required(name: string): string {
    const value = process.env[name];
    if (value === undefined || value.trim() === '') {
        throw new Error(
            `Missing required environment variable ${name}. ` +
            `Copy .env.example to .env and fill it in.`,
        );
    }
    return value;
}

/** Optional boolean flag, defaulting to false. */
function optionalBool(name: string): boolean {
    return (process.env[name] ?? '').toLowerCase() === 'true';
}

export const AppDataSource = new DataSource({
    type: 'postgres',

    host: required('DB_HOST'),
    port: Number(required('DB_PORT')),
    username: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),

    /* Listed explicitly rather than with a glob. A glob is shorter, but it
       silently picks up anything dropped into the folder - including a
       half-finished entity - and the failure then looks like a migration
       bug. This list is also the checklist for "all six entities exist". */
    entities: [User, Project, ProjectMember, Task, Tag, Comment],

    /* Migrations are read from the compiled-or-ts path. The challenge X3
       migration lives in src/migrations-challenge/ and is NOT picked up
       here on purpose - see README.md, section "Challenge X3". */
    migrations: ['src/migrations/*.ts'],
    migrationsTableName: 'migrations_history',

    /* THE setting of the week. Never true. */
    synchronize: false,

    /* Turned on from .env when we need to see or count the SQL. */
    logging: optionalBool('DB_LOGGING'),
});
