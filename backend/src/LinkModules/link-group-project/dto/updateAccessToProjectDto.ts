import { Allow, IsEnum } from 'class-validator';
import { GroupProjectRights } from '../../../enum/rights';
import { ApiProperty } from '@nestjs/swagger';

export class UpdateAccessToProjectDto {
  @ApiProperty()
  @Allow()
  projectId: number;

  @ApiProperty()
  @IsEnum(GroupProjectRights)
  rights: GroupProjectRights;

  @ApiProperty()
  @Allow()
  groupId: number;
}
