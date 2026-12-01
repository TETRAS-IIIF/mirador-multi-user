import { Allow, IsString } from 'class-validator';
import { User } from '../../users/entities/user.entity';
import { UserGroupTypes } from '../../../enum/user-group-types';

export class CreateUserGroupDto {
  @IsString()
  title: string;

  @Allow()
  ownerId: number;

  /** Only its id is read. */
  @Allow()
  user: User;

  /** Set by the server; a value sent by the client is dropped. */
  type: UserGroupTypes;
}
