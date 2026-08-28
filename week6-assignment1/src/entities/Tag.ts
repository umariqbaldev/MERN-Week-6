/* ---------------------------------------------------------------------
 *  Tag  ->  table "tags"        (problem C3, inverse side)
 *
 *  Week-5 columns being reproduced:
 *      id PK, name UNIQUE NOT NULL
 *
 *  This side of the many-to-many is the PLAIN inverse: @ManyToMany with
 *  no @JoinTable. The join table is declared once, on Task. Declaring it
 *  on both sides produces two join tables and the bug only surfaces once
 *  there is data in the wrong one.
 * ------------------------------------------------------------------- */

import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToMany,
    Unique,
    Check,
} from 'typeorm';

import { Task } from './Task';

@Entity('tags')
@Unique('tags_name_key', ['name'])
@Check('tags_name_not_blank', `btrim("name") <> ''`)
export class Tag {
    @PrimaryGeneratedColumn('identity', {
        name: 'id',
        type: 'int',
        generatedIdentity: 'BY DEFAULT',
        primaryKeyConstraintName: 'tags_pkey',
    })
    id!: number;

    @Column({ name: 'name', type: 'text', nullable: false })
    name!: string;

    /* No @JoinTable here - see the file header.
       But the onDelete DOES belong here: TypeORM applies a @ManyToMany's
       relation options only to the foreign key on its OWN side of the
       join table. Declaring CASCADE on Task alone left the tag_id key at
       `ON DELETE NO ACTION`, so deleting a tag would have errored instead
       of un-tagging. Found by reading the generated SQL, not by guessing. */
    @ManyToMany(() => Task, (task) => task.tags, {
        onDelete: 'CASCADE',
    })
    tasks!: Task[];
}
