import { IsOptional } from 'class-validator';
import { UserGroup } from '../../user-group/entities/user-group.entity';

export class CreateMediaDto {
  path?: string;

  idCreator: number;

  title: string;

  description: string;

  /** Set by the server (upload), never read from a request body. */
  tags?: string[];
  @IsOptional()
  user_group: UserGroup;
}
