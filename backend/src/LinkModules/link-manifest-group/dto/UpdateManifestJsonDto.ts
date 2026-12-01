import { Allow, IsOptional } from 'class-validator';

/**
 * New JSON of a manifest stored in MMU. Where the file is (hash, path) and
 * its origin are read from the database: values sent by clients are dropped.
 */
export class UpdateManifestJsonDto {
  /** Manifest id (the frontend sends `manifestId`). */
  @IsOptional()
  manifestId?: number;

  @IsOptional()
  id?: number;

  /** IIIF manifest, stored as sent. */
  @Allow()
  json: unknown;
}
