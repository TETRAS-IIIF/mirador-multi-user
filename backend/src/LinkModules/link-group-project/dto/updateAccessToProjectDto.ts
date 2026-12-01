import { IsEnum } from 'class-validator';
import { GroupProjectRights } from '../../../enum/rights';
import { ApiProperty } from '@nestjs/swagger';

export class UpdateAccessToProjectDto {
  @ApiProperty()
  projectId: number;

  @ApiProperty()
  @IsEnum(GroupProjectRights)
  rights: GroupProjectRights;

  @ApiProperty()
  groupId: number;
}
