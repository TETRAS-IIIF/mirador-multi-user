/** How sure the assistant was of a draft (`confidence` in its content). */
export type Confidence = 'low' | 'medium' | 'high';

const LEVELS: readonly string[] = ['low', 'medium', 'high'];

/** The assistant's confidence; null when not rated (older drafts, people). */
export function confidenceOf(
  content: Record<string, unknown> | undefined,
): Confidence | null {
  const value = content?.confidence;
  return typeof value === 'string' && LEVELS.includes(value)
    ? (value as Confidence)
    : null;
}

/** "Check carefully" first: low, medium, not rated, then high. */
const RANK: Record<string, number> = { low: 0, medium: 1, none: 2, high: 3 };

export const confidenceRank = (confidence: Confidence | null) =>
  RANK[confidence ?? 'none'];

/** Items sorted "Check carefully" first; the order is kept within a level. */
export function byConfidence<T extends { content: Record<string, unknown> }>(
  items: T[],
): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      rank: confidenceRank(confidenceOf(item.content)),
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ item }) => item);
}

/** Low or medium: shown as "Check carefully". */
export const needsCareful = (confidence: Confidence | null) =>
  confidence === 'low' || confidence === 'medium';
