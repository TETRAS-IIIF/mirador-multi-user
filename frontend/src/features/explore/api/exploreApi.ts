import storage from '../../../utils/storage.ts';
import { HttpError } from '../../../utils/errorMessage.ts';

/** A published snapshot as the public `GET /explore` returns it. */
export interface ExploreCard {
  hash: string;
  title: string;
  description: string | null;
  authorName: string | null;
  tags: string[];
  period: string | null;
  institution: string | null;
  rights: string | null;
  publishedAt: string | null;
  /** Backend path of the thumbnail, e.g. `/snapshots/<hash>/thumbnail?v=1`. */
  thumbnailUrl: string;
}

export interface ExplorePage {
  items: ExploreCard[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CardFields {
  description: string | null;
  tags: string[] | null;
  period: string | null;
  institution: string | null;
  authorName: string | null;
  rights: string | null;
}

export type CardField = keyof CardFields;

/** A snapshot's Explore card, as its owner edits it. */
export interface SnapshotCardView {
  id: number;
  hash: string;
  title: string;
  card: CardFields;
  /** Fields not saved yet, prefilled from the project. */
  defaulted: CardField[];
  listed: boolean;
  termsAcceptedAt: string | null;
  publishedAt: string | null;
  moderation: 'ok' | 'unlisted' | 'taken_down';
  hasContent: boolean;
  hasThumbnail: boolean;
  /** Owner-only preview path, or null. */
  thumbnailUrl: string | null;
  thumbnailCandidates: string[];
  exploreEnabled: boolean;
}

/** What a listing request lacked (400 from `PUT .../listing`). */
export type ListingRequirement = 'description' | 'thumbnail' | 'terms';

/** An error answer of the Explore API, with its body when it is JSON. */
export class ExploreApiError extends HttpError {
  constructor(
    status: number,
    message: string,
    public readonly body: Record<string, unknown> | null,
  ) {
    super(status, message);
    this.name = 'ExploreApiError';
  }

  /** The missing listing requirements, when the server listed them. */
  get missing(): ListingRequirement[] {
    const missing = this.body?.missing;
    return Array.isArray(missing) ? (missing as ListingRequirement[]) : [];
  }
}

/** Absolute URL of a backend path (`/explore`, a thumbnail path...). */
export const backendUrl = (path: string) =>
  `${import.meta.env.VITE_BACKEND_URL}${path.startsWith('/') ? '' : '/'}${path}`;

const authHeader = (): Record<string, string> => ({
  Authorization: `Bearer ${storage.getToken()}`,
});

async function readJson<T>(response: Response, what: string): Promise<T> {
  if (!response.ok) {
    let body: Record<string, unknown> | null = null;
    try {
      body = await response.json();
    } catch {
      // Not JSON: the status is enough.
    }
    const message =
      typeof body?.message === 'string'
        ? body.message
        : `${what} failed (${response.status})`;
    throw new ExploreApiError(response.status, message, body);
  }
  return (await response.json()) as T;
}

export interface ExploreSearch {
  page?: number;
  q?: string;
  tag?: string;
}

/** The public Explore listing. A 404 means Explore is off. */
export const fetchExplore = async ({
  page = 1,
  q,
  tag,
}: ExploreSearch): Promise<ExplorePage> => {
  const params = new URLSearchParams({ page: String(page) });
  if (q?.trim()) params.set('q', q.trim());
  if (tag?.trim()) params.set('tag', tag.trim());
  const response = await fetch(backendUrl(`/explore?${params}`));
  return readJson<ExplorePage>(response, 'Explore');
};

const cardPath = (snapshotId: number, rest = 'card') =>
  backendUrl(`/explore/snapshots/${snapshotId}/${rest}`);

export const getSnapshotCard = async (snapshotId: number) =>
  readJson<SnapshotCardView>(
    await fetch(cardPath(snapshotId), { headers: authHeader() }),
    'Snapshot card',
  );

export type CardUpdate = Partial<CardFields> & { title?: string };

export const updateSnapshotCard = async (
  snapshotId: number,
  update: CardUpdate,
) =>
  readJson<SnapshotCardView>(
    await fetch(cardPath(snapshotId), {
      method: 'PATCH',
      headers: { ...authHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify(update),
    }),
    'Snapshot card update',
  );

export const setSnapshotListing = async (
  snapshotId: number,
  listing: { listed: boolean; termsAccepted?: boolean },
) =>
  readJson<SnapshotCardView>(
    await fetch(cardPath(snapshotId, 'listing'), {
      method: 'PUT',
      headers: { ...authHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify(listing),
    }),
    'Snapshot listing',
  );

export const uploadSnapshotThumbnail = async (
  snapshotId: number,
  file: File,
) => {
  const form = new FormData();
  form.append('file', file);
  return readJson<SnapshotCardView>(
    await fetch(cardPath(snapshotId, 'thumbnail'), {
      method: 'POST',
      headers: authHeader(),
      body: form,
    }),
    'Thumbnail upload',
  );
};

export const setSnapshotThumbnailFromUrl = async (
  snapshotId: number,
  url: string,
) =>
  readJson<SnapshotCardView>(
    await fetch(cardPath(snapshotId, 'thumbnail/url'), {
      method: 'POST',
      headers: { ...authHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    }),
    'Thumbnail',
  );

/** The owner's thumbnail preview (needs the token), as an object URL. */
export const fetchOwnerThumbnail = async (path: string): Promise<string> => {
  const response = await fetch(backendUrl(path), { headers: authHeader() });
  if (!response.ok) {
    throw new HttpError(response.status, 'Thumbnail preview failed');
  }
  return URL.createObjectURL(await response.blob());
};
