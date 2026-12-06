/**
 * @ mentions in the assistant chat: MMU elements the user picks while
 * typing, sent with the message (mmu-agents-backend checks each one with the
 * user's rights). In the input the user sees `@label`; the message sent
 * carries `@[label](kind:id)` tokens, which the chat shows as chips.
 */

export const MENTION_KINDS = [
  'manifest',
  'canvas',
  'annotation',
  'media',
  'project',
  'metadataFormat',
  'user',
  'group',
] as const;
export type MentionKind = (typeof MENTION_KINDS)[number];

export type Mention = {
  kind: MentionKind;
  /** MMU id (project, media, user, group), IIIF id (manifest, canvas, annotation) or title (metadata format). */
  id: string;
  /** canvas: its manifest. */
  manifestId?: string;
  /** annotation: the canvas it targets. */
  canvasId?: string;
  /** As shown in the chip and typed after @ in the input. */
  label: string;
  /** Display only, never sent: second line of the preview. */
  detail?: string;
  /** Display only: small image shown in the chip and its preview. */
  thumbnail?: string;
  /** Display only: the media a click opens in a new tab. */
  href?: string;
};

/** What the assistant receives for each mention (no display-only fields). */
export function requestMentions(mentions: Mention[]): Mention[] {
  return mentions.map(({ kind, id, manifestId, canvasId, label }) => ({
    kind,
    id,
    label,
    ...(manifestId ? { manifestId } : {}),
    ...(canvasId ? { canvasId } : {}),
  }));
}

/** A mention offered by the picker (`detail` tells similar ones apart). */
export type MentionCandidate = Mention;

/** At most this many mentions in one message (the assistant's limit). */
export const MAX_MENTIONS = 20;
const MAX_LABEL = 80;

const KIND_PATTERN = MENTION_KINDS.join('|');
const TOKEN = new RegExp(
  `@\\[([^\\]\\n]*)\\]\\((${KIND_PATTERN}):([^)\\s]+)\\)`,
  'g',
);

/** Characters that would end a token (`)`, spaces) are percent-encoded. */
const encodeId = (id: string) =>
  id.replace(
    /[()%\s]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );
const decodeId = (id: string) => {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
};

/** A label safe inside `@[…]`: one line, no brackets, not too long. */
export function cleanLabel(label: string): string {
  const text = label
    .replace(/[[\]\n\r]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text;
}

export function mentionToken(mention: Mention): string {
  return `@[${cleanLabel(mention.label)}](${mention.kind}:${encodeId(mention.id)})`;
}

export type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'mention'; kind: MentionKind; id: string; label: string };

/** Splits a sent message into text and mentions, to show mentions as chips. */
export function splitMentions(text: string): MessagePart[] {
  const parts: MessagePart[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0;
    if (start > last)
      parts.push({ type: 'text', text: text.slice(last, start) });
    parts.push({
      type: 'mention',
      label: match[1],
      kind: match[2] as MentionKind,
      id: decodeId(match[3]),
    });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ type: 'text', text: text.slice(last) });
  return parts;
}

/**
 * The `@query` being typed before the caret, if any: `@` at the start or
 * after a space, then up to 40 characters on the same line.
 */
export function mentionQuery(
  input: string,
  caret: number,
): { start: number; query: string } | null {
  const before = input.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  if (query.length > 40 || /[\n\r]/.test(query) || query.startsWith(' '))
    return null;
  return { start: at, query };
}

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * Candidates matching the query (every word, accents ignored), a few per
 * kind, in MENTION_KINDS order. Already picked ones are left out.
 */
export function filterCandidates(
  candidates: MentionCandidate[],
  query: string,
  picked: Mention[] = [],
  perKind = 5,
): MentionCandidate[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const taken = new Set(picked.map((m) => `${m.kind}\u0000${m.id}`));
  const counts = new Map<MentionKind, number>();
  const kept: MentionCandidate[] = [];
  for (const kind of MENTION_KINDS) {
    for (const c of candidates) {
      if (c.kind !== kind || taken.has(`${c.kind}\u0000${c.id}`)) continue;
      const haystack = normalize(`${c.label} ${c.detail ?? ''}`);
      if (!words.every((w) => haystack.includes(w))) continue;
      const count = counts.get(kind) ?? 0;
      if (count >= perKind) break;
      counts.set(kind, count + 1);
      kept.push(c);
    }
  }
  return kept;
}

/**
 * The label to show for a newly picked mention: its own, made unique among
 * those already picked (two canvases may both be called "f. 1").
 */
export function uniqueLabel(mention: Mention, picked: Mention[]): string {
  const base = cleanLabel(mention.label) || mention.kind;
  const used = new Set(picked.map((m) => m.label));
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base} (${n})`)) n += 1;
  return `${base} (${n})`;
}

/** Replaces the `@query` (from `start` to `caret`) with `@label `. */
export function insertMention(
  input: string,
  start: number,
  caret: number,
  label: string,
): { text: string; caret: number } {
  const inserted = `@${label} `;
  return {
    text: input.slice(0, start) + inserted + input.slice(caret),
    caret: start + inserted.length,
  };
}

/** Removes the first `@label` of a mention from the input (chip removed). */
export function removeMentionText(input: string, label: string): string {
  const at = input.indexOf(`@${label}`);
  if (at < 0) return input;
  const end = at + label.length + 1;
  const after = input[end] === ' ' ? end + 1 : end;
  return input.slice(0, at) + input.slice(after);
}

/**
 * What is sent: the message with each picked `@label` turned into a token,
 * and the picked mentions still present in the text (a mention whose
 * `@label` the user deleted is dropped). Longest labels first, so
 * "f. 1 (2)" is not taken for "f. 1".
 */
export function encodeMessage(
  input: string,
  picked: Mention[],
): { message: string; mentions: Mention[] } {
  if (picked.length === 0) return { message: input, mentions: [] };
  const byLabel = new Map(picked.map((m) => [`@${m.label}`, m]));
  // One pass, longest label first: at each position the first alternative
  // that matches wins, and a token's own text is never matched again.
  const pattern = new RegExp(
    [...byLabel.keys()]
      .sort((a, b) => b.length - a.length)
      .map((typed) => typed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|'),
    'g',
  );
  const present = new Set<Mention>();
  const message = input.replace(pattern, (typed) => {
    const mention = byLabel.get(typed)!;
    present.add(mention);
    return mentionToken(mention);
  });
  return {
    message,
    mentions: picked.filter((m) => present.has(m)).slice(0, MAX_MENTIONS),
  };
}
