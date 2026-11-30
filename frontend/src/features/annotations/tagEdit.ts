/** Reading and changing the tags of a W3C annotation. */

type Body = { purpose?: string; value?: unknown; type?: string };

const bodiesOf = (content: Record<string, any>): Body[] => {
  const body = content.body;
  if (Array.isArray(body)) return body;
  return body ? [body] : [];
};

export const tagsOfAnnotation = (content: Record<string, any>): string[] =>
  bodiesOf(content)
    .filter((b) => b?.purpose === 'tagging' && typeof b.value === 'string')
    .map((b) => b.value as string);

/**
 * The annotation with exactly these tags (`tagging` bodies, after the
 * others). The annotation editor's own copy (`maeData.tags`) follows, or it
 * would bring the old tags back on its next save.
 */
export const withTags = (
  content: Record<string, any>,
  tags: string[],
): Record<string, any> => {
  const unique = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
  const others = bodiesOf(content).filter((b) => b?.purpose !== 'tagging');
  const next: Record<string, any> = {
    ...content,
    body: [
      ...others,
      ...unique.map((value) => ({
        type: 'TextualBody',
        purpose: 'tagging',
        value,
      })),
    ],
  };
  if (content.maeData && typeof content.maeData === 'object') {
    next.maeData = {
      ...content.maeData,
      tags: unique.map((value) => ({ label: value, value })),
    };
  }
  return next;
};

/** Adds and removes tags; null when nothing changes. */
export const changeTags = (
  content: Record<string, any>,
  add: string[],
  remove: string[],
): Record<string, any> | null => {
  const current = tagsOfAnnotation(content);
  const next = [
    ...current.filter((t) => !remove.includes(t)),
    ...add.filter((t) => !current.includes(t)),
  ];
  const same =
    next.length === current.length && next.every((t, i) => t === current[i]);
  return same ? null : withTags(content, next);
};
