import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { IsNumberString, IsString } from 'class-validator';
import { LinkMediaGroup } from '../../../LinkModules/link-media-group/entities/link-media-group.entity';
import { mediaOrigin } from '../../../enum/origins';
import { mediaTypes } from '../../../enum/mediaTypes';

/**
 * Deleting a media sets `deletedAt` (soft delete): the row is left out of
 * every read (TypeORM adds `deletedAt IS NULL`), its file stays on disk so
 * the URLs used in manifests keep working, it can be restored, and it is
 * purged (row and file) after `MEDIA_TRASH_DAYS` days.
 */
@Entity()
@Index('IDX_media_deleted_at', ['deletedAt'])
export class Media {
  @PrimaryGeneratedColumn()
  id: number;

  @IsString()
  @Column({ nullable: true })
  url: string;

  @IsString()
  @Column({ nullable: true })
  path: string;

  @Column({ nullable: true, type: 'longtext' })
  thumbnailUrl: string;

  @IsString()
  @Column({ nullable: true })
  hash: string;

  @IsString()
  @Column()
  title: string;

  @Column({ type: 'json', nullable: true })
  metadata: any;

  /** Free labels (e.g. the folder a file was uploaded from). */
  @Column({ type: 'json', nullable: true })
  tags: string[] | null;

  @Column({ type: 'enum', enum: mediaOrigin })
  origin: mediaOrigin;

  @Column({ type: 'enum', enum: mediaTypes })
  mediaTypes: mediaTypes;

  @IsString()
  @Column()
  description: string;

  @IsNumberString()
  @Column()
  idCreator: number;

  @CreateDateColumn({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP(6)',
  })
  public created_at: Date;

  @UpdateDateColumn({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP(6)',
    onUpdate: 'CURRENT_TIMESTAMP(6)',
  })
  public updated_at: Date;

  @DeleteDateColumn({ type: 'datetime', precision: 6, nullable: true })
  deletedAt: Date | null;

  @OneToMany(() => LinkMediaGroup, (linkMediaGroup) => linkMediaGroup.media)
  linkMediaGroup: LinkMediaGroup;
}
