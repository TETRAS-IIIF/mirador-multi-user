import { Allow, IsOptional } from 'class-validator';
import { MediaGroupRights } from '../../../enum/rights';

export class AddMediaToGroupDto {
  @Allow()
  userGroupId: number;

  @Allow()
  mediasId: number[];

  @IsOptional()
  rights?: MediaGroupRights;
}
