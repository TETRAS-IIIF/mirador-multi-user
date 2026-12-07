import {
  Allow,
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { MEDIA_TAG_MAX_LENGTH, MEDIA_TAGS_MAX } from '../utils/mediaTags';

/**
 * Media fields a client may change. The UI sends the whole media: where the
 * file is (hash, path, url), its origin, type and creator are dropped.
 */
export class UpdateMediaDto {
  @Allow()
  id: number;

  @IsOptional()
  title?: string;

  @IsOptional()
  description?: string;

  @IsOptional()
  thumbnailUrl?: string;

  @IsOptional()
  metadata?: any;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MEDIA_TAGS_MAX)
  @IsString({ each: true })
  @MaxLength(MEDIA_TAG_MAX_LENGTH, { each: true })
  tags?: string[];
}
