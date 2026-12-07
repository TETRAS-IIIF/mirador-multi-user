import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IIIFCanvases } from '../component/ManifestCreationForm';
import {
  type CanvasEditorModel,
  canvasesFromManifest,
  editorSignature,
} from '../utils/manifestCanvases.ts';
import { useMediaSizes } from './useMediaSizes.ts';

/**
 * State of the canvas editor of a stored manifest. It lives in the edit
 * dialog, not in the tab, so switching tabs keeps the edits.
 */
export const useManifestCanvasEditor = () => {
  const [manifest, setManifest] = useState<Record<string, unknown> | null>(
    null,
  );
  const [model, setModel] = useState<CanvasEditorModel | null>(null);
  const [canvases, setCanvases] = useState<IIIFCanvases[]>([]);
  const pendingSizes = useMediaSizes(canvases, setCanvases);

  const initial = useMemo(
    () => (model ? editorSignature(model.canvases) : ''),
    [model],
  );
  const dirty = !!model && editorSignature(canvases) !== initial;
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  /**
   * Shows the canvases of this manifest JSON. Unless `force`, does nothing
   * while the editor holds edits: they are never dropped silently.
   */
  const load = useCallback((json: Record<string, unknown>, force = false) => {
    if (dirtyRef.current && !force) return;
    const next = canvasesFromManifest(json);
    setManifest(json);
    setModel(next);
    setCanvases(next.canvases);
  }, []);

  const reset = useCallback(() => {
    if (model) setCanvases(model.canvases);
  }, [model]);

  return {
    manifest,
    model,
    canvases,
    setCanvases,
    pendingSizes,
    dirty,
    load,
    reset,
  };
};

export type ManifestCanvasEditor = ReturnType<typeof useManifestCanvasEditor>;
