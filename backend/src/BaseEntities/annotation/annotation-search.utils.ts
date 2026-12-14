/**
 * Fields derived from an annotation's W3C content and stored in their own
 * columns, so the annotations page can filter, sort and page in SQL.
 */

/** Bump when the derivation changes: rows below it are refreshed at startup. */
export const SEARCH_FIELDS_VERSION = 2;

const MAX_TEXT = 60000;
const MAX_TAGS = 100;

/** How sure the assistant was of a draft (`confidence` in its content). */
export const CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

export interface SearchFields {
  searchText: string;
  creatorName: string | null;
  tags: string[];
  uncertain: boolean;
  hasSources: boolean;
  confidence: Confidence | null;
  annotatedAt: Date | null;
  searchFieldsVersion: number;
}

type Body = {
  purpose?: unknown;
  value?: unknown;
  type?: unknown;
  id?: unknown;
};

const bodiesOf = (content: any): Body[] => {
  const body = content?.body;
  if (Array.isArray(body))
    return body.filter((b) => b && typeof b === 'object');
  return body && typeof body === 'object' ? [body] : [];
};

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Text of an HTML fragment: tags removed, common entities decoded. */
export const htmlToText = (html: string): string =>
  html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (match, code: string) => {
      if (code[0] === '#') {
        const n =
          code[1].toLowerCase() === 'x'
            ? parseInt(code.slice(2), 16)
            : parseInt(code.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : match;
      }
      return ENTITIES[code.toLowerCase()] ?? match;
    })
    .replace(/\s+/g, ' ')
    .trim();

/** `creator` as a name: a string, `{ name }`, or the first of a list. */
export const creatorNameOf = (creator: unknown): string | null => {
  const first = Array.isArray(creator) ? creator[0] : creator;
  if (typeof first === 'string') return first.trim().slice(0, 255) || null;
  if (first && typeof first === 'object') {
    const name = (first as any).name ?? (first as any).nickname;
    if (typeof name === 'string') return name.trim().slice(0, 255) || null;
  }
  return null;
};

/**
 * The annotation editor's `creationDate`, written in the browser's short
 * style, day first (`29/11/2026 14:03`), as the frontend reads it.
 */
export const parseEditorDate = (value: string): Date | null => {
  const match = value.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2}))?/,
  );
  if (!match) return null;
  const [, day, month, year, hours = '0', minutes = '0'] = match;
  const fullYear = year.length === 2 ? 2000 + Number(year) : Number(year);
  const date = new Date(
    fullYear,
    Number(month) - 1,
    Number(day),
    Number(hours),
    Number(minutes),
  );
  return Number.isNaN(date.getTime()) ? null : date;
};

/** When the annotation says it was made: `creationDate`, else `created`. */
export const annotatedAtOf = (content: any): Date | null => {
  if (typeof content?.creationDate === 'string') {
    const date = parseEditorDate(content.creationDate);
    if (date) return date;
  }
  if (typeof content?.created === 'string') {
    const date = new Date(content.created);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return null;
};

export const tagsOf = (content: any): string[] => {
  const tags = bodiesOf(content)
    .filter((b) => b.purpose === 'tagging' && typeof b.value === 'string')
    .map((b) => (b.value as string).trim())
    .filter(Boolean);
  return [...new Set(tags)].slice(0, MAX_TAGS);
};

/** True when the assistant flagged the annotation (`assessing` body). */
export const isUncertain = (content: any): boolean =>
  bodiesOf(content).some(
    (b) =>
      b.purpose === 'assessing' &&
      typeof b.value === 'string' &&
      b.value.replace(/^\s*uncertain\s*:\s*/i, '').trim() !== '',
  );

/**
 * True when the annotation cites at least one web page: a `linking` body
 * whose `id` is an http(s) URL (the assistant's sources).
 */
export const hasSourcesOf = (content: any): boolean =>
  bodiesOf(content).some(
    (b) =>
      b.purpose === 'linking' &&
      typeof b.id === 'string' &&
      /^https?:\/\/\S+$/i.test(b.id.trim()),
  );

/**
 * The assistant's `confidence` (low, medium or high) at the top level of
 * the content; null when absent or unknown (older drafts, human annotations).
 */
export const confidenceOf = (content: any): Confidence | null => {
  const value = content?.confidence;
  return typeof value === 'string' &&
    (CONFIDENCE_LEVELS as readonly string[]).includes(value)
    ? (value as Confidence)
    : null;
};

export function deriveSearchFields(content: any): SearchFields {
  const tags = tagsOf(content);
  const creatorName = creatorNameOf(content?.creator);
  const texts = bodiesOf(content)
    .filter((b) => b.purpose !== 'tagging' && typeof b.value === 'string')
    .map((b) => htmlToText(b.value as string));
  const motivation = Array.isArray(content?.motivation)
    ? content.motivation.join(' ')
    : typeof content?.motivation === 'string'
      ? content.motivation
      : '';
  const searchText = [...texts, ...tags, creatorName ?? '', motivation]
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_TEXT);

  return {
    searchText,
    creatorName,
    tags,
    uncertain: isUncertain(content),
    hasSources: hasSourcesOf(content),
    confidence: confidenceOf(content),
    annotatedAt: annotatedAtOf(content),
    searchFieldsVersion: SEARCH_FIELDS_VERSION,
  };
}

/** Canvas of an annotation page id (`<canvas>/annotationPage`). */
export const canvasOfPage = (annotationPageId: string): string =>
  annotationPageId.replace(/\/annotationPage$/, '');

/** Annotation page id of a canvas. */
export const pageOfCanvas = (canvasId: string): string =>
  `${canvasId.replace(/\/annotationPage$/, '')}/annotationPage`;

/** `%`, `_` and `\` matched literally in a LIKE pattern. */
export const escapeLike = (value: string): string =>
  value.replace(/[\\%_]/g, (c) => `\\${c}`);
