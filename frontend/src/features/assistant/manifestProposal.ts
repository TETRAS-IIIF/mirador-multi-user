import { MEDIA_TYPES } from '../../utils/mmu_types.ts';
import type { IIIFCanvases } from '../manifest/component/ManifestCreationForm.tsx';
import type { AssistantEvent } from './api.ts';

export type ManifestDiff = Extract<AssistantEvent, { type: 'manifest_diff' }>;

/** What the assistant proposes for the creation form. */
export interface CreationProposal {
  /** Changes on each new proposal, so the form applies it once. */
  key: number;
  title?: string;
  thumbnail?: string;
  canvases: IIIFCanvases[];
}

/** Field suggestions for the edit form (title, description, metadata). */
export interface EditSuggestions {
  key: number;
  title?: string;
  description?: string;
  metadata: { label: string; value: string }[];
}

const asText = (value: unknown) =>
  typeof value === 'string' ? value : value == null ? '' : String(value);

const suggested = (diff: ManifestDiff, field: string) => {
  const found = diff.fields.find((f) => f.field === field);
  return found ? asText(found.suggested) : undefined;
};

const mediaType = (type: string) =>
  type === 'video'
    ? MEDIA_TYPES.VIDEO
    : type === 'audio'
      ? MEDIA_TYPES.AUDIO
      : type === 'image'
        ? MEDIA_TYPES.IMAGE
        : MEDIA_TYPES.OTHER;

/** The creation form's values from a manifest_diff. */
export function toCreationProposal(
  diff: ManifestDiff,
  key = Date.now(),
): CreationProposal {
  return {
    key,
    title: suggested(diff, 'label'),
    thumbnail: diff.thumbnail?.url,
    canvases: (diff.newCanvases ?? []).map((canvas, canvasIndex) => ({
      label: canvas.label,
      fromAssistant: true,
      media: canvas.layers.map((layer, layerIndex) => ({
        title: `media-${canvasIndex + 1}-${layerIndex + 1}`,
        value: layer.url,
        type: mediaType(layer.mediaType),
        thumbnailUrl:
          layer.mediaType === 'image'
            ? (layer.thumbnailUrl ?? layer.url)
            : (layer.thumbnailUrl ?? undefined),
        label: layer.label ?? undefined,
      })),
    })),
  };
}

/** Whether a diff has something for the creation form. */
export const hasCreationContent = (diff: ManifestDiff) =>
  Boolean(
    diff.newCanvases?.length ||
    diff.thumbnail ||
    diff.fields.some((f) => f.field === 'label'),
  );

/** The edit form's suggestions from a manifest_diff. */
export function toEditSuggestions(
  diff: ManifestDiff,
  key = Date.now(),
): EditSuggestions {
  return {
    key,
    title: suggested(diff, 'label'),
    description: suggested(diff, 'summary'),
    metadata: diff.fields
      .filter((f) => f.field.startsWith('metadata.'))
      .map((f) => ({
        label: f.field.slice('metadata.'.length),
        value: asText(f.suggested),
      })),
  };
}

/**
 * Hand-off from a project's assistant to the Manifests page, possibly in
 * another tab: kept in localStorage for a few minutes, read once.
 */
const STORAGE_KEY = 'mmu.assistant.manifestProposal';
const MAX_AGE_MS = 5 * 60 * 1000;

export function stashManifestProposal(diff: ManifestDiff, now = Date.now()) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ at: now, diff }));
  } catch {
    // Private mode or full storage: the hand-off is a convenience only.
  }
}

function readStash(now: number): ManifestDiff | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const { at, diff } = JSON.parse(raw);
    if (typeof at !== 'number' || now - at > MAX_AGE_MS || !diff) return null;
    return diff as ManifestDiff;
  } catch {
    return null;
  }
}

export const hasStashedManifestProposal = (now = Date.now()) =>
  readStash(now) !== null;

/** Returns the stashed proposal, if fresh, and forgets it. */
export function takeManifestProposal(now = Date.now()): ManifestDiff | null {
  const diff = readStash(now);
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  return diff;
}
