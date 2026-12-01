/* eslint-disable @typescript-eslint/no-explicit-any -- Mirador's Redux state and IIIF JSON are untyped. */
import { cleanLabel, type MentionCandidate } from './mentions.ts';
import { activeWindow } from './viewerBridge.ts';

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
    candidates.push({ kind: 'manifest', id: manifestId, label: manifestLabel });
    canvasesOf(json).forEach((canvas: any, index: number) => {
      const id = idOf(canvas);
      if (!id) return;
      candidates.push({
        kind: 'canvas',
        id,
        manifestId,
        label: cleanLabel(iiifText(canvas.label)) || `#${index + 1}`,
        detail: manifestLabel,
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

/** The user's MMU manifests, media, projects and metadata formats. */
export function libraryCandidates({
  manifests = [],
  medias = [],
  projects = [],
  metadataFormats = [],
}: {
  /** MMU manifests, mentioned by MMU id (Manifests page: no viewer). */
  manifests?: { id: number; title: string }[];
  medias?: { id: number; title: string; mediaTypes?: string }[];
  projects?: { id: number; title?: string; name?: string }[];
  metadataFormats?: { title: string }[];
}): MentionCandidate[] {
  return [
    ...manifests.map((m) => ({
      kind: 'manifest' as const,
      id: String(m.id),
      label: cleanLabel(m.title ?? '') || `#${m.id}`,
    })),
    ...medias.map((m) => ({
      kind: 'media' as const,
      id: String(m.id),
      label: cleanLabel(m.title ?? '') || `#${m.id}`,
      detail: m.mediaTypes,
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
  ];
}
