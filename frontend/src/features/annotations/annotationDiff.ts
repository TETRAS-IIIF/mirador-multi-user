/** What a person changed in an annotation the assistant wrote. */

type Body = { purpose?: unknown; value?: unknown };

const bodiesOf = (content: any): Body[] => {
  const body = content?.body;
  if (Array.isArray(body))
    return body.filter((b) => b && typeof b === 'object');
  return body && typeof body === 'object' ? [body] : [];
};

const htmlToText = (html: string): string => {
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]*>/g, ' ');
  return (
    new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''
  );
};

/** Text of the describing bodies (not tags, not the assistant's notes). */
export const textOf = (content: any): string =>
  bodiesOf(content)
    .filter(
      (b) =>
        b.purpose !== 'tagging' &&
        b.purpose !== 'assessing' &&
        typeof b.value === 'string',
    )
    .map((b) => htmlToText(b.value as string))
    .join('\n')
    .replace(/[ \t]+/g, ' ')
    .trim();

export const tagsOf = (content: any): string[] =>
  bodiesOf(content)
    .filter((b) => b.purpose === 'tagging' && typeof b.value === 'string')
    .map((b) => b.value as string);

export type DiffPart = { kind: 'same' | 'added' | 'removed'; text: string };

/** Longest common subsequence over words; enough for annotation texts. */
export const diffWords = (before: string, after: string): DiffPart[] => {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  // Too long for a quadratic table: show it as replaced.
  if (a.length * b.length > 400_000) {
    return [
      ...(before ? [{ kind: 'removed' as const, text: before }] : []),
      ...(after ? [{ kind: 'added' as const, text: after }] : []),
    ];
  }
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] =
        a[i] === b[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const push = (kind: DiffPart['kind'], text: string) => {
    const last = parts[parts.length - 1];
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push('same', a[i]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      push('removed', a[i++]);
    } else {
      push('added', b[j++]);
    }
  }
  while (i < a.length) push('removed', a[i++]);
  while (j < b.length) push('added', b[j++]);
  return parts;
};

export interface AnnotationChanges {
  text: DiffPart[];
  textChanged: boolean;
  tagsAdded: string[];
  tagsRemoved: string[];
  targetChanged: boolean;
}

/** Differences between the assistant's version and the current one. */
export const compareAnnotations = (
  original: any,
  current: any,
): AnnotationChanges => {
  const before = textOf(original);
  const after = textOf(current);
  const oldTags = tagsOf(original);
  const newTags = tagsOf(current);
  return {
    text: diffWords(before, after),
    textChanged: before !== after,
    tagsAdded: newTags.filter((t) => !oldTags.includes(t)),
    tagsRemoved: oldTags.filter((t) => !newTags.includes(t)),
    targetChanged:
      JSON.stringify(original?.target ?? null) !==
      JSON.stringify(current?.target ?? null),
  };
};
