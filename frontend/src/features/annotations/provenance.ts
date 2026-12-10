import type { TFunction } from 'i18next';

/**
 * Name of a W3C `creator` (or any agent): a plain string, an agent object
 * (`{ type: 'Person', name }`, `nickname` as a fallback), or a list of
 * those (names joined). Anything else gives an empty string, so a creator
 * of an unexpected shape never breaks the page nor shows "[object Object]".
 */
export const creatorName = (creator: unknown): string => {
  if (Array.isArray(creator)) {
    return creator.map(creatorName).filter(Boolean).join(', ');
  }
  if (typeof creator === 'string') return creator.trim();
  if (creator && typeof creator === 'object') {
    const { name, nickname } = creator as {
      name?: unknown;
      nickname?: unknown;
    };
    if (typeof name === 'string') return name.trim();
    if (typeof nickname === 'string') return nickname.trim();
  }
  return '';
};

/** What the provenance line needs from an annotation row. */
export interface ProvenanceSource {
  origin?: 'human' | 'ai';
  status?: 'draft' | 'published';
  model?: string | null;
  acceptedBy?: string | null;
  acceptedAt?: string | null;
}

const modelOf = (
  row: ProvenanceSource,
  content: Record<string, unknown> | undefined,
) => {
  if (row.model) return row.model;
  const generator = content?.generator as { model?: unknown } | undefined;
  return typeof generator?.model === 'string' ? generator.model : null;
};

/**
 * "Suggested by AI (<model>) · checked by <name> on <date>", or "· not yet
 * checked" for a draft. Null for an annotation written by a person.
 * The reviewer comes from the row, else from the annotation's `reviewedBy`
 * (written by the server on accept).
 */
export const provenanceLabel = (
  row: ProvenanceSource | undefined,
  content: Record<string, unknown> | undefined,
  t: TFunction,
  locale: string | string[] = navigator.language,
): string | null => {
  if (!row || row.origin !== 'ai') return null;
  const model = modelOf(row, content) ?? t('annotations.unknownModel');
  const suggested = t('annotations.provenance.suggested', { model });
  if (row.status === 'draft') {
    return `${suggested} · ${t('annotations.provenance.notChecked')}`;
  }
  const name = row.acceptedBy || creatorName(content?.reviewedBy);
  const when = row.acceptedAt ?? content?.lastReviewed;
  const time = typeof when === 'string' ? new Date(when) : null;
  const date =
    time && !Number.isNaN(time.getTime())
      ? time.toLocaleDateString(locale, { dateStyle: 'medium' })
      : '';
  let checked: string;
  if (name && date) {
    checked = t('annotations.provenance.checkedByOn', { name, date });
  } else if (name) {
    checked = t('annotations.provenance.checkedBy', { name });
  } else {
    checked = t('annotations.provenance.checked');
  }
  return `${suggested} · ${checked}`;
};
