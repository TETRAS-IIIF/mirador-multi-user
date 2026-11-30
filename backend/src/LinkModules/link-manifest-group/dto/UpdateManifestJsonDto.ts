/**
 * New JSON of a manifest stored in MMU. Where the file is (hash, path) and
 * its origin are read from the database: values sent by clients are ignored.
 */
export class UpdateManifestJsonDto {
  /** Manifest id (the frontend sends `manifestId`). */
  manifestId?: number;

  id?: number;

  json: unknown;
}
