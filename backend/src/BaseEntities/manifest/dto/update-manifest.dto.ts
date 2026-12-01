import { Allow, IsOptional } from 'class-validator';

/**
 * Manifest fields a client may change. The UI sends the whole manifest:
 * where the file is (hash, path, url), its origin and creator are dropped.
 */
export class UpdateManifestDto {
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
