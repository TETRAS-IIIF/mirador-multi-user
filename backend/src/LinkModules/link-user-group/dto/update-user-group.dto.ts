import { PartialType } from '@nestjs/mapped-types';
import { User_UserGroupRights } from '../../../enum/rights';
import { CreateUserGroupDto } from '../../../BaseEntities/user-group/dto/create-user-group.dto';

export class UpdateUserGroupDto extends PartialType(CreateUserGroupDto) {
  /** Ignored: a group's owner cannot be changed through an update. */
  ownerId?: number;
  id: number;
  /** Ignored. */
  rights?: User_UserGroupRights;
  description?: string;
  thumbnailUrl?: string;
}
