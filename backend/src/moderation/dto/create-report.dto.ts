import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { SnapshotReportReason } from '../../BaseEntities/snapshot/entities/snapshot-report.entity';

export const REPORT_MESSAGE_MAX_LENGTH = 1000;

/** A visitor's report on a published snapshot. */
export class CreateReportDto {
  @IsEnum(SnapshotReportReason)
  reason: SnapshotReportReason;

  @IsOptional()
  @IsString()
  @MaxLength(REPORT_MESSAGE_MAX_LENGTH)
  message?: string;
}
