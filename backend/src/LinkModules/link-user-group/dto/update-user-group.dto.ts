import { PartialType, PickType } from '@nestjs/mapped-types';
import { Allow, IsOptional } from 'class-validator';
import { User_UserGroupRights } from '../../../enum/rights';
import { CreateUserGroupDto } from '../../../BaseEntities/user-group/dto/create-user-group.dto';

/**
 * Group fields a client may change. The UI sends the whole group: owner and
 * type are dropped so they can't be changed through this route.
 */
export class UpdateUserGroupDto extends PartialType(
  PickType(CreateUserGroupDto, ['title'] as const),
) {
  @Allow()
  id: number;

  @IsOptional()
  description?: string;

  @IsOptional()
  thumbnailUrl?: string;

  /** Not accepted from clients. */
  ownerId: number;

  /** Not accepted from clients. */
  rights: User_UserGroupRights;
}
