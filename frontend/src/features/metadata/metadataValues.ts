/** Values saved for a metadata format: term → text. */
export type MetadataValues = Record<string, string>;

/** A term of a metadata format. */
export type MetadataFormatField = {
  term: string;
  label: string;
  uri?: string;
  definition?: string;
  comment?: string;
};

export type MetadataFormat = {
  id: number;
  title: string;
  creatorId?: number;
  metadata: MetadataFormatField[];
};

/** Value of `term`: the exact key first, then a key differing in case only. */
export function valueOf(
  values: Record<string, unknown> | null | undefined,
  term: string,
): string {
  if (!values) return '';
  const exact = values[term];
  if (typeof exact === 'string') return exact;
  const wanted = term.toLowerCase();
  for (const [key, value] of Object.entries(values)) {
    if (key.toLowerCase() === wanted && typeof value === 'string') return value;
  }
  return '';
}

/**
 * A copy of `values` with `term` set to `value`. Keys differing from `term`
 * in case only are dropped, so the term is stored once (the backend matches
 * terms ignoring case).
 */
export function withValue(
  values: Record<string, string> | null | undefined,
  term: string,
  value: string,
): MetadataValues {
  const wanted = term.toLowerCase();
  const copy: MetadataValues = {};
  for (const [key, existing] of Object.entries(values ?? {})) {
    if (key !== term && key.toLowerCase() === wanted) continue;
    copy[key] = existing;
  }
  copy[term] = value;
  return copy;
}

/**
 * Terms edited elsewhere in the edit dialog (title, description, date,
 * creator…): not shown as metadata fields.
 */
export function isEditedElsewhere(term: string, item: object): boolean {
  const lower = term.toLowerCase();
  if (lower === 'date' && 'created_at' in item) return true;
  if (lower === 'creator' && 'ownerId' in item) return true;
  return Object.keys(item).some((key) => key.toLowerCase() === lower);
}

/**
 * Cells of a block copied from a spreadsheet: one line per row, cells
 * separated by tabs. A single trailing line break is ignored.
 */
export function parsePastedCells(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines.map((line) => line.split('\t'));
}

/** The format field a suggestion is for: by label or term, ignoring case. */
export function fieldForLabel(
  fields: MetadataFormatField[] | undefined,
  label: string,
): MetadataFormatField | undefined {
  const wanted = label.trim().toLowerCase();
  return fields?.find(
    (field) =>
      field.label?.trim().toLowerCase() === wanted ||
      field.term.trim().toLowerCase() === wanted,
  );
}
