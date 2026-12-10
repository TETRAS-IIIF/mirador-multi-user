/** Result of a bulk action for one item. */
export type BulkResult<T> =
  { item: T; ok: true } | { item: T; ok: false; error: unknown };

/** Requests sent at once by a bulk action: fast, without flooding the server. */
export const BULK_CONCURRENCY = 4;

/**
 * Runs `action` on every item, at most `limit` at a time. A failure does not
 * stop the others: each item gets its own result, in the items' order.
 */
export const runWithLimit = async <T>(
  items: T[],
  action: (item: T) => Promise<unknown>,
  limit = BULK_CONCURRENCY,
): Promise<BulkResult<T>[]> => {
  const results: BulkResult<T>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      try {
        await action(item);
        results[index] = { item, ok: true };
      } catch (error) {
        results[index] = { item, ok: false, error };
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, worker),
  );
  return results;
};

/** Adds a tag to a list once (case-insensitive), keeping the others. */
export const withTag = (tags: string[] | null | undefined, tag: string) => {
  const current = tags ?? [];
  return current.some((t) => t.toLowerCase() === tag.toLowerCase())
    ? current
    : [...current, tag];
};

/** Whether a list has a tag (case-insensitive). */
export const hasTag = (tags: string[] | null | undefined, tag: string) =>
  (tags ?? []).some((t) => t.toLowerCase() === tag.toLowerCase());

/** The list without a tag (case-insensitive), keeping the others in order. */
export const withoutTag = (tags: string[] | null | undefined, tag: string) =>
  (tags ?? []).filter((t) => t.toLowerCase() !== tag.toLowerCase());
