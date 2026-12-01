import { PartialType } from '@nestjs/mapped-types';
import { Allow } from 'class-validator';
import { CreateLinkUserGroupDto } from './create-link-user-group.dto';
import { User_UserGroupRights } from '../../../enum/rights';

export class UpdateLinkUserGroupDto extends PartialType(
  CreateLinkUserGroupDto,
) {
  @Allow()
  groupId: number;
  userId: number;
  rights: User_UserGroupRights;
}
