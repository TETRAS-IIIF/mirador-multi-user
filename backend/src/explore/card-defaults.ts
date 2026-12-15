/**
 * Default values of a snapshot's Explore card, taken from its project, and
 * the images the owner can pick as thumbnail. Pure functions, unit tested.
 *
 * A snapshot is a frozen copy: these defaults are only offered when a card
 * field is still empty; the owner saves them (or their own values) on the
 * snapshot.
 */

export const CARD_LIMITS = {
  title: 255,
  description: 5000,
  tags: 20,
  tag: 50,
  period: 255,
  institution: 255,
  authorName: 255,
  rights: 512,
} as const;

/** Card fields an owner edits. */
export interface CardFields {
  description: string | null;
  tags: string[] | null;
  period: string | null;
  institution: string | null;
  authorName: string | null;
  rights: string | null;
}

export const CARD_FIELDS: (keyof CardFields)[] = [
  'description',
  'tags',
  'period',
  'institution',
  'authorName',
  'rights',
];

/** What the defaults are read from. */
export interface CardSource {
  project: {
    description?: string | null;
    tags?: unknown;
    thumbnailUrl?: string | null;
    userWorkspace?: unknown;
  } | null;
  /** Values of the project's metadata formats (term → value), any format. */
  metadataValues: Record<string, unknown>[];
  /** The snapshot's `creator` (owner's name when it was published). */
  creator?: string | null;
}

const MAX_MANIFESTS = 10;
const CANVASES_PER_MANIFEST = 3;
const MAX_CANDIDATES = 12;
const SERVICE_SIZE = '!600,600';

const isObject = (v: unknown): v is Record<string, any> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const clip = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text ? [...text].slice(0, max).join('') : null;
};

/** Cleans a list of tags: trimmed, unique, at most CARD_LIMITS.tags. */
export function cleanTags(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const tags: string[] = [];
  for (const tag of value) {
    const clean = clip(tag, CARD_LIMITS.tag);
    if (clean && !tags.includes(clean)) tags.push(clean);
    if (tags.length >= CARD_LIMITS.tags) break;
  }
  return tags.length ? tags : null;
}

/** Value of a metadata term (case ignored) in the first format that has it. */
function term(values: Record<string, unknown>[], name: string, max: number) {
  for (const set of values) {
    if (!isObject(set)) continue;
    for (const [key, value] of Object.entries(set)) {
      if (key.toLowerCase() === name.toLowerCase()) {
        const text = clip(value, max);
        if (text) return text;
      }
    }
  }
  return null;
}

/** The manifests of a Mirador workspace, as `constructSnapshotWorkspace` reads them. */
function workspaceManifests(workspace: unknown): Record<string, any>[] {
  if (!isObject(workspace)) return [];
  const manifests = isObject(workspace.manifests)
    ? workspace.manifests
    : workspace;
  return Object.values(manifests)
    .map((entry) => (isObject(entry) ? entry.json : undefined))
    .filter(isObject)
    .slice(0, MAX_MANIFESTS);
}

/** First string of a value that may be a string or a list. */
const firstString = (value: unknown): string | null => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.find((v) => typeof v === 'string');
  return null;
};

/** Rights of the first manifest that states them (v3 `rights`, v2 `license`). */
function manifestRights(workspace: unknown): string | null {
  for (const json of workspaceManifests(workspace)) {
    const rights = clip(
      firstString(json.rights) ?? firstString(json.license),
      CARD_LIMITS.rights,
    );
    if (rights) return rights;
  }
  return null;
}

const httpUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.toString()
      : null;
  } catch {
    return null;
  }
};

const resourceId = (r: unknown): string | null =>
  isObject(r) ? (firstString(r.id) ?? firstString(r['@id'])) : firstString(r);

/** A small rendition through the IIIF image service, else the image itself. */
function imageUrl(body: unknown): string | null {
  if (!isObject(body)) return httpUrl(body);
  const services = Array.isArray(body.service) ? body.service : [body.service];
  for (const service of services) {
    const id = httpUrl(resourceId(service));
    if (id)
      return `${id.replace(/\/+$/, '')}/full/${SERVICE_SIZE}/0/default.jpg`;
  }
  return httpUrl(resourceId(body));
}

/** Image of each of the first canvases of a manifest (Presentation 2 or 3). */
function canvasImages(json: Record<string, any>): string[] {
  const urls: string[] = [];
  const v3 = Array.isArray(json.items) ? json.items : [];
  for (const canvas of v3.slice(0, CANVASES_PER_MANIFEST)) {
    const page = Array.isArray(canvas?.items) ? canvas.items[0] : undefined;
    const annotation = Array.isArray(page?.items) ? page.items[0] : undefined;
    const body = Array.isArray(annotation?.body)
      ? annotation.body[0]
      : annotation?.body;
    const url = imageUrl(body);
    if (url) urls.push(url);
  }
  const sequence = Array.isArray(json.sequences) ? json.sequences[0] : null;
  const v2 = Array.isArray(sequence?.canvases) ? sequence.canvases : [];
  for (const canvas of v2.slice(0, CANVASES_PER_MANIFEST)) {
    const image = Array.isArray(canvas?.images) ? canvas.images[0] : undefined;
    const url = imageUrl(image?.resource);
    if (url) urls.push(url);
  }
  return urls;
}

/**
 * Images the owner can pick as the card's thumbnail, in order: the project
 * thumbnail, then for each manifest its thumbnail and its first canvases.
 * Only these URLs are fetched by the backend (see SnapshotCardService).
 */
export function thumbnailCandidates(source: CardSource): string[] {
  const urls: string[] = [];
  const add = (url: string | null) => {
    if (url && !urls.includes(url)) urls.push(url);
  };
  add(httpUrl(source.project?.thumbnailUrl));
  for (const json of workspaceManifests(source.project?.userWorkspace)) {
    const thumbnail = Array.isArray(json.thumbnail)
      ? json.thumbnail[0]
      : json.thumbnail;
    add(imageUrl(thumbnail));
    canvasImages(json).forEach(add);
  }
  return urls.slice(0, MAX_CANDIDATES);
}

/** Card values offered when a field of the snapshot is still empty. */
export function cardDefaults(source: CardSource): CardFields {
  const { project, metadataValues } = source;
  return {
    description: clip(project?.description, CARD_LIMITS.description),
    tags: cleanTags(project?.tags),
    period: term(metadataValues, 'date', CARD_LIMITS.period),
    institution: term(metadataValues, 'publisher', CARD_LIMITS.institution),
    authorName:
      term(metadataValues, 'creator', CARD_LIMITS.authorName) ??
      clip(source.creator, CARD_LIMITS.authorName),
    rights: manifestRights(project?.userWorkspace),
  };
}

/** The saved card, each empty field filled with its default. */
export function withDefaults(
  saved: CardFields,
  defaults: CardFields,
): { card: CardFields; defaulted: (keyof CardFields)[] } {
  const card = { ...saved };
  const defaulted: (keyof CardFields)[] = [];
  for (const field of CARD_FIELDS) {
    const value = saved[field];
    const empty =
      value === null ||
      value === undefined ||
      (Array.isArray(value) ? value.length === 0 : value === '');
    if (empty && defaults[field] !== null) {
      (card as any)[field] = defaults[field];
      defaulted.push(field);
    }
  }
  return { card, defaulted };
}
