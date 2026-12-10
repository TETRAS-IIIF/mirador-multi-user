import { BadRequestException } from '@nestjs/common';

/** Most tags a media can carry, and the longest tag. */
export const MEDIA_TAGS_MAX = 50;
export const MEDIA_TAG_MAX_LENGTH = 100;

/**
 * The `tags` field of an upload (multipart, so a JSON string): an array of
 * non-empty strings, trimmed and without duplicates. Null when absent or
 * empty. Throws a 400 for anything else.
 */
export function parseUploadTags(raw: unknown): string[] | null {
  if (raw === undefined || raw === null || raw === '') return null;
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new BadRequestException('tags must be a JSON array of strings.');
    }
  }
  if (
    !Array.isArray(value) ||
    value.length > MEDIA_TAGS_MAX ||
    !value.every(
      (tag) => typeof tag === 'string' && tag.length <= MEDIA_TAG_MAX_LENGTH,
    )
  ) {
    throw new BadRequestException(
      `tags must be an array of at most ${MEDIA_TAGS_MAX} strings of at most ${MEDIA_TAG_MAX_LENGTH} characters.`,
    );
  }
  const tags = [
    ...new Set((value as string[]).map((tag) => tag.trim()).filter(Boolean)),
  ];
  return tags.length ? tags : null;
}
