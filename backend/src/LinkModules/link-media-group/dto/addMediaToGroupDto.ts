import { MediaGroupRights } from '../../../enum/rights';
import {
  ArrayNotEmpty,
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
} from 'class-validator';

export class AddMediaToGroupDto {
  @IsNumber()
  userGroupId: number;

  @IsArray()
  @ArrayNotEmpty()
  @IsNumber({}, { each: true })
  mediasId: number[];

  @IsOptional()
  @IsEnum(MediaGroupRights)
  rights?: MediaGroupRights;
}
