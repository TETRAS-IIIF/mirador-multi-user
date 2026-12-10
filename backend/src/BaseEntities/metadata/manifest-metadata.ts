/***********************************************************
 * Writes the metadata saved in MMU (a metadata format's terms and their
 * values) into the `metadata` list of a IIIF manifest, so that viewers
 * (Mirador's information panel) and other IIIF tools show it.
 *
 * Only the `metadata` list changes. Each term is one entry, labelled with
 * the term's label in the format:
 * - Presentation 3: { label: { none: [label] }, value: { none: [value] } }
 * - Presentation 2: { label, value }
 * The language is "none": neither format labels nor typed values say
 * which language they are in.
 *
 * Title, description and rights are not mapped to the manifest's `label`,
 * `summary`, `rights` or `requiredStatement`: `label` comes from the MMU
 * title, `rights` must be a license URI, and a hosted manifest may already
 * have its own `summary` or `requiredStatement`.
 *
 * Which entries are MMU's: for a term with a value, the first entry with
 * the term's label is replaced (or a new one appended); for a term
 * without a value, the entries holding the previous MMU value of that term
 * are removed. Entries the manifest had with another label, or with the
 * same label and another value, stay. Running it twice gives the same
 * manifest.
 **********************************************************/
import { presentationVersion } from '../../utils/iiif-validation/manifest-validator';

/** A term of a metadata format. */
export interface FormatField {
  term?: unknown;
  label?: unknown;
}

/** Values saved for a format: term → text. */
export type MetadataValues = Record<string, unknown> | null | undefined;

export interface ManifestMetadataResult {
  /** The manifest with its metadata; a copy, the input is not changed. */
  json: Record<string, unknown>;
  changed: boolean;
  /** Why nothing was done, when the manifest cannot take metadata. */
  skipped?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Texts of a label or value: a string, a language map, @value objects. */
function texts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(texts);
  if (isObject(value)) {
    if ('@value' in value) return texts(value['@value']);
    return Object.values(value).flatMap(texts);
  }
  return [];
}

const normalize = (text: string) => text.trim().toLowerCase();

/** Value of `term` in `values`, trimmed; terms are matched ignoring case. */
export function termValue(values: MetadataValues, term: string): string {
  if (!isObject(values)) return '';
  const wanted = term.toLowerCase();
  for (const [key, value] of Object.entries(values)) {
    if (key.toLowerCase() === wanted && typeof value === 'string') {
      return value.trim();
    }
  }
  return '';
}

/** Terms of a format with their labels (the term when it has none). */
export function formatFields(
  fields: unknown,
): { term: string; label: string }[] {
  if (!Array.isArray(fields)) return [];
  return (fields as FormatField[])
    .filter((field) => isObject(field) && typeof field.term === 'string')
    .map((field) => {
      const term = (field.term as string).trim();
      const label =
        typeof field.label === 'string' && field.label.trim()
          ? field.label.trim()
          : term;
      return { term, label };
    })
    .filter((field) => field.term !== '');
}

function entry(version: 2 | 3, label: string, value: string) {
  return version === 3
    ? { label: { none: [label] }, value: { none: [value] } }
    : { label, value };
}

const hasLabel = (item: unknown, label: string) =>
  isObject(item) &&
  texts(item.label).some((text) => normalize(text) === normalize(label));

const hasValue = (item: unknown, value: string) => {
  if (!isObject(item)) return false;
  const values = texts(item.value).map((text) => text.trim());
  return values.length > 0 && values.every((text) => text === value);
};

/**
 * Writes `values` (the terms of `fields`) into the manifest's `metadata`.
 * `previous` holds the values saved before, to remove an entry whose term
 * was emptied.
 */
export function writeMetadataIntoManifest(
  manifest: unknown,
  fields: unknown,
  values: MetadataValues,
  previous: MetadataValues,
): ManifestMetadataResult {
  if (!isObject(manifest)) {
    return { json: {}, changed: false, skipped: 'not a JSON object' };
  }
  const json = structuredClone(manifest);
  if (json.metadata !== undefined && !Array.isArray(json.metadata)) {
    return { json, changed: false, skipped: '"metadata" is not a list' };
  }
  const version = presentationVersion(json);
  const before: unknown[] = Array.isArray(json.metadata) ? json.metadata : [];
  let list = [...before];

  for (const { term, label } of formatFields(fields)) {
    const value = termValue(values, term);
    const old = termValue(previous, term);
    if (value) {
      if (list.some((item) => hasLabel(item, label) && hasValue(item, value))) {
        continue;
      }
      const index =
        old !== ''
          ? list.findIndex(
              (item) => hasLabel(item, label) && hasValue(item, old),
            )
          : -1;
      const target =
        index !== -1 ? index : list.findIndex((item) => hasLabel(item, label));
      if (target === -1) list.push(entry(version, label, value));
      else list[target] = entry(version, label, value);
    } else if (old) {
      list = list.filter(
        (item) => !(hasLabel(item, label) && hasValue(item, old)),
      );
    }
  }

  const changed = JSON.stringify(list) !== JSON.stringify(before);
  if (changed) {
    if (list.length === 0 && manifest.metadata === undefined) {
      delete json.metadata;
    } else {
      json.metadata = list;
    }
  }
  return { json, changed };
}
