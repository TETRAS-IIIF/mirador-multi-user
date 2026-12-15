import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { SnapshotModeration } from '../../BaseEntities/snapshot/entities/snapshot-moderation.enum';

/** An admin decision on a snapshot. */
export class SetModerationDto {
  @IsEnum(SnapshotModeration)
  moderation: SnapshotModeration;

  /** Also mark the snapshot's open reports as handled. */
  @IsOptional()
  @IsBoolean()
  resolveReports?: boolean;
}
