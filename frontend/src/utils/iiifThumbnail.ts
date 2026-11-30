/* eslint-disable @typescript-eslint/no-explicit-any -- manifests are untyped JSON */

/** URL of one IIIF thumbnail value: a string, a resource, or a list of them. */
const thumbnailId = (value: any): string | undefined => {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first === 'string') return first || undefined;
  const id = first?.id ?? first?.['@id'];
  return typeof id === 'string' && id ? id : undefined;
};

/**
 * Thumbnail URL of a IIIF manifest (v2 or v3): the manifest's own thumbnail
 * (`{ "@id" }` in v2 and older MMU manifests, `[{ id }]` in v3), else the
 * first canvas's one.
 */
export const manifestThumbnailUrl = (manifest: any): string | undefined =>
  thumbnailId(manifest?.thumbnail) ??
  thumbnailId(manifest?.items?.[0]?.thumbnail);
