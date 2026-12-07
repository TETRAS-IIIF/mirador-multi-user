import { Allow } from 'class-validator';

/** A manifest to check (POST /link-manifest-group/manifest/validate). */
export class ValidateManifestDto {
  /** IIIF manifest, as it would be saved. */
  @Allow()
  json: unknown;
}
