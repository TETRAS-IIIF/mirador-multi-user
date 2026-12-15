import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

/** Which snapshot to update from its project, and that project. */
export class RepublishSnapshotDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  snapshotId: number;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  projectId: number;
}
