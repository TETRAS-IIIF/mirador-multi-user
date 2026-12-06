/* eslint-disable @typescript-eslint/no-explicit-any -- Mirador's Redux state and IIIF JSON are untyped. */
import { cleanLabel, type MentionCandidate } from './mentions.ts';
import { activeWindow } from './viewerBridge.ts';
import { hostedFileUrl, mediaThumbnailUrl } from '../../utils/mediaUrls.ts';

type Viewer = { store: { getState: () => any } } | undefined;

/** A IIIF label (v3 language map, v2 string or list) as plain text. */
export function iiifText(value: any): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value))
    return value.map((v) => iiifText(v?.['@value'] ?? v)).join(' ');
  if (typeof value === 'object') {
    if ('@value' in value) return String(value['@value']);
    const first = Object.values(value)[0];
    return iiifText(first);
  }
  return String(value);
}

const stripHtml = (value: string) =>
  value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Canvases of a manifest JSON (IIIF 3 items, or IIIF 2 first sequence). */
function canvasesOf(json: any): any[] {
  if (Array.isArray(json?.items)) return json.items;
  return json?.sequences?.[0]?.canvases ?? [];
}

const idOf = (resource: any): string | undefined =>
  resource?.id ?? resource?.['@id'];

/** Only web URLs end up in an <img> or a link (no javascript:, data:…). */
export const webUrl = (value: unknown): string | undefined =>
  typeof value === 'string' && /^https?:\/\//i.test(value) ? value : undefined;

/** `thumbnail` of a IIIF resource (string, object or list; v2 or v3). */
function thumbnailOf(resource: any): string | undefined {
  const thumbnail = resource?.thumbnail;
  const first = Array.isArray(thumbnail) ? thumbnail[0] : thumbnail;
  return webUrl(typeof first === 'string' ? first : idOf(first));
}

/** Image of a canvas: its first painted image (the default one of a Choice). */
function canvasImage(canvas: any): { url?: string; service?: any } {
  let body = canvas?.items?.[0]?.items?.[0]?.body;
  if (body?.type === 'Choice') body = body.items?.[0];
  if (body) {
    const service = Array.isArray(body.service)
      ? body.service[0]
      : body.service;
    return { url: idOf(body), service };
  }
  let resource = canvas?.images?.[0]?.resource;
  if (resource?.['@type'] === 'oa:Choice') resource = resource.default;
  const service = Array.isArray(resource?.service)
    ? resource.service[0]
    : resource?.service;
  return { url: idOf(resource), service };
}

/** Small and full-size images of a canvas, when it has some. */
export function canvasPreview(canvas: any): {
  thumbnail?: string;
  href?: string;
} {
  const { url, service } = canvasImage(canvas);
  const base = webUrl(idOf(service)?.replace(/\/+$/, ''));
  const v3 =
    service?.type === 'ImageService3' ||
    String(service?.['@context'] ?? '').includes('/image/3');
  const full = base
    ? `${base}/full/${v3 ? 'max' : 'full'}/0/default.jpg`
    : undefined;
  return {
    thumbnail:
      thumbnailOf(canvas) ??
      (base ? `${base}/full/!240,240/0/default.jpg` : webUrl(url)),
    href: full ?? webUrl(url) ?? thumbnailOf(canvas),
  };
}

/** Short label of an annotation: start of its text, else its tags. */
export function annotationLabel(annotation: any): string {
  const bodies = Array.isArray(annotation?.body)
    ? annotation.body
    : annotation?.body
      ? [annotation.body]
      : [];
  const text = stripHtml(
    bodies
      .filter((b: any) => b?.purpose !== 'tagging')
      .map((b: any) => String(b?.value ?? b?.chars ?? ''))
      .join(' '),
  );
  const tags = bodies
    .filter((b: any) => b?.purpose === 'tagging')
    .map((b: any) => String(b?.value ?? ''))
    .filter(Boolean);
  return cleanLabel(text.slice(0, 40) || tags.join(', '));
}

/**
 * What the viewer has loaded: the open manifests, their canvases, and the
 * annotations of the canvas open in the active window.
 */
export function viewerCandidates(viewer: Viewer): MentionCandidate[] {
  const state = viewer?.store?.getState();
  if (!state) return [];
  const candidates: MentionCandidate[] = [];
  for (const [manifestId, entry] of Object.entries<any>(
    state.manifests ?? {},
  )) {
    const json = entry?.json;
    if (!json) continue;
    const manifestLabel = cleanLabel(iiifText(json.label)) || manifestId;
    const canvases = canvasesOf(json);
    const cover = thumbnailOf(json);
    const firstPage = canvases[0] ? canvasPreview(canvases[0]) : {};
    candidates.push({
      kind: 'manifest',
      id: manifestId,
      label: manifestLabel,
      thumbnail: cover ?? firstPage.thumbnail,
      href: cover ?? firstPage.href,
    });
    canvases.forEach((canvas: any, index: number) => {
      const id = idOf(canvas);
      if (!id) return;
      candidates.push({
        kind: 'canvas',
        id,
        manifestId,
        label: cleanLabel(iiifText(canvas.label)) || `#${index + 1}`,
        detail: manifestLabel,
        ...canvasPreview(canvas),
      });
    });
  }
  const window = activeWindow(viewer as any);
  const pages = window?.canvasId
    ? state.annotations?.[window.canvasId]
    : undefined;
  for (const page of Object.values<any>(pages ?? {})) {
    for (const annotation of page?.json?.items ?? page?.json?.resources ?? []) {
      const id = idOf(annotation);
      if (!id) continue;
      candidates.push({
        kind: 'annotation',
        id,
        canvasId: window!.canvasId,
        label: annotationLabel(annotation) || id.split('/').pop() || id,
        detail: annotation?.['mmu:status'] === 'draft' ? 'draft' : undefined,
      });
    }
  }
  return candidates;
}

/** A media of the user's library, as the MMU API returns it. */
export type MediaLike = {
  id: number;
  title: string;
  mediaTypes?: string;
  hash?: string;
  path?: string;
  url?: string;
  thumbnailUrl?: string;
};

/** Thumbnail and file of a media: uploaded (file server) or linked. */
export function mediaPreview(media: MediaLike): {
  thumbnail?: string;
  href?: string;
} {
  const visual = media.mediaTypes === 'image' || media.mediaTypes === 'video';
  if (media.hash) {
    return {
      thumbnail: visual ? webUrl(mediaThumbnailUrl(media)) : undefined,
      href: media.path ? webUrl(hostedFileUrl(media)) : undefined,
    };
  }
  const href = webUrl(media.url);
  return {
    thumbnail:
      webUrl(media.thumbnailUrl) ??
      (media.mediaTypes === 'image' ? href : undefined),
    href,
  };
}

/** One of the user's shared groups, with the members MMU listed. */
export type GroupLike = {
  id: number;
  title: string;
  thumbnailUrl?: string;
  members: { id: number; name: string }[];
};

/** A member of one of the user's groups, and the groups they share. */
export type PersonLike = { id: number; name: string; groups: string[] };

/** Names listed in the preview of a group, after which "…". */
const MEMBERS_SHOWN = 5;

/** The user's MMU manifests, media, projects, metadata formats, groups and people. */
export function libraryCandidates({
  manifests = [],
  medias = [],
  projects = [],
  metadataFormats = [],
  groups = [],
  people = [],
}: {
  /** MMU manifests, mentioned by MMU id (Manifests page: no viewer). */
  manifests?: { id: number; title: string; thumbnailUrl?: string }[];
  medias?: MediaLike[];
  projects?: { id: number; title?: string; name?: string }[];
  metadataFormats?: { title: string }[];
  /** The user's shared groups (never their personal one). */
  groups?: GroupLike[];
  /** Members of those groups, the user left out. */
  people?: PersonLike[];
}): MentionCandidate[] {
  return [
    ...manifests.map((m) => ({
      kind: 'manifest' as const,
      id: String(m.id),
      label: cleanLabel(m.title ?? '') || `#${m.id}`,
      thumbnail: webUrl(m.thumbnailUrl),
      href: webUrl(m.thumbnailUrl),
    })),
    ...medias.map((m) => ({
      kind: 'media' as const,
      id: String(m.id),
      label: cleanLabel(m.title ?? '') || `#${m.id}`,
      detail: m.mediaTypes,
      ...mediaPreview(m),
    })),
    ...projects.map((p) => ({
      kind: 'project' as const,
      id: String(p.id),
      label: cleanLabel(p.title ?? p.name ?? '') || `#${p.id}`,
    })),
    ...metadataFormats
      .filter((f) => typeof f?.title === 'string' && f.title)
      .map((f) => ({
        kind: 'metadataFormat' as const,
        id: f.title,
        label: cleanLabel(f.title),
      })),
    ...people.map((p) => ({
      kind: 'user' as const,
      id: String(p.id),
      label: cleanLabel(p.name ?? '') || `#${p.id}`,
      detail: p.groups.join(', ') || undefined,
    })),
    ...groups.map((g) => {
      // Preview and search: the first members' names.
      const names = g.members.map((m) => m.name).filter(Boolean);
      const shown = names.slice(0, MEMBERS_SHOWN);
      if (names.length > MEMBERS_SHOWN) shown.push('…');
      return {
        kind: 'group' as const,
        id: String(g.id),
        label: cleanLabel(g.title ?? '') || `#${g.id}`,
        detail: shown.join(', ') || undefined,
        thumbnail: webUrl(g.thumbnailUrl),
      };
    }),
  ];
}
