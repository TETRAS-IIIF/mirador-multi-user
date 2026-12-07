import dayjs from 'dayjs';
import type { TFunction } from 'i18next';

/** What the labels need of a batch (an assistant chat turn or background job). */
export type NamedBatch = {
  id: number;
  kind?: string | null;
  title?: string | null;
  createdAt?: string | null;
};

/** The batch's name: its title, else what wrote it (chat, background job…). */
export const batchName = (batch: NamedBatch, t: TFunction) =>
  batch.title?.trim() ||
  (batch.kind
    ? t(`batch.kind.${batch.kind}`, { defaultValue: batch.kind })
    : t('batch.untitled'));

/**
 * How every list shows a batch: its name, then `#id · date`, then `extra`
 * (model, project…) when given.
 */
export const batchLabel = (
  batch: NamedBatch,
  t: TFunction,
  extra: (string | null | undefined)[] = [],
) =>
  [
    batchName(batch, t),
    `#${batch.id}`,
    batch.createdAt ? dayjs(batch.createdAt).format('L LT') : null,
    ...extra,
  ]
    .filter(Boolean)
    .join(' · ');
