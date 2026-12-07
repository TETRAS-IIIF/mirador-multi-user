import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';

/**
 * Types and helpers of the manifest creation form (the step-by-step wizard
 * in `ManifestCreationWizard.tsx`).
 */

// Characters a manifest title cannot hold: it becomes part of a URL.
export const unsafeOrReservedRegex = /[<>{}|\\^`"[\]@:?#!$&'()*+,;=]/;
export const unsafeOrReservedRegexGlobal = new RegExp(
  unsafeOrReservedRegex.source,
  'g',
);

export interface MediaField {
  title: string;
  value: string;
  type: MEDIA_TYPES | undefined;
  thumbnailUrl?: string;
  duration?: number;
  height?: number;
  width?: number;
  /** Layer label, used when the canvas has several layers. */
  label?: string;
}

export interface IIIFCanvases {
  /** Stable id in the form (React key, moves); never sent to MMU. */
  id?: string;
  /** The library media this canvas was made from, if any; not sent. */
  sourceMediaId?: number;
  label?: string;
  /** Filled in by the assistant (shown as a draft; not sent to MMU). */
  fromAssistant?: boolean;
  /** One media, or several image layers; the first is the default layer. */
  media: MediaField[];
}

/** The canvas as sent to MMU: without the form's own marks. */
export const withoutFormMarks = (canvas: IIIFCanvases): IIIFCanvases => {
  const copy = { ...canvas };
  delete copy.fromAssistant;
  delete copy.id;
  delete copy.sourceMediaId;
  return copy;
};
