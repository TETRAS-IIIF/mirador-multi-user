import { Allow, IsOptional, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { GroupProjectRights } from '../../../enum/rights';
import { UserGroup } from '../../../BaseEntities/user-group/entities/user-group.entity';
import { ApiProperty } from '@nestjs/swagger';

/**
 * Project fields a client may change. The UI sends the whole project it
 * holds (dates, lock, owner...): everything else is dropped, so it can't be
 * written through Object.assign.
 */
export class ProjectUpdateFieldsDto {
  @Allow()
  id: number;

  @IsOptional()
  title?: string;

  @IsOptional()
  description?: string;

  @IsOptional()
  thumbnailUrl?: string;

  /** Mirador workspace, stored as sent. */
  @IsOptional()
  userWorkspace?: any;

  @IsOptional()
  metadata?: any;

  @IsOptional()
  noteTemplate?: any;

  @IsOptional()
  tags?: string[];
}

export class UpdateProjectGroupDto {
  @ApiProperty()
  @IsOptional()
  id: number;

  @ApiProperty()
  @ValidateNested()
  @Type(() => ProjectUpdateFieldsDto)
  project: ProjectUpdateFieldsDto;

  @ApiProperty()
  @IsOptional()
  rights?: GroupProjectRights;

  /** Only its id is read. */
  @ApiProperty()
  @IsOptional()
  group?: UserGroup;

  @ApiProperty()
  @IsOptional()
  noteTemplate?: any;

  @ApiProperty()
  @IsOptional()
  tags?: string[];
}
