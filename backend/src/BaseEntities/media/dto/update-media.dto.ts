import { Allow, IsOptional } from 'class-validator';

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
}
