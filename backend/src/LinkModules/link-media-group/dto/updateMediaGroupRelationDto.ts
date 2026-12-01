import { Allow, IsEnum } from 'class-validator';
import { MediaGroupRights } from '../../../enum/rights';

export class UpdateMediaGroupRelationDto {
  @Allow()
  mediaId: number;

  @Allow()
  userGroupId: number;

  @IsEnum(MediaGroupRights)
  rights: MediaGroupRights;
}
