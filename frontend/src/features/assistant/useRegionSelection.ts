import { useEffect, useRef, useState } from 'react';
import type { Region } from './api.ts';
import { clearRegionOverlay, selectRegion } from './viewerBridge.ts';

export interface RegionSelection {
  canvasId: string;
  region: Region;
}

/** A region of the open canvas the next messages are about, drawn on the viewer. */
export function useRegionSelection(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any,
  projectId: number | undefined,
) {
  const [regionSelection, setRegionSelection] =
    useState<RegionSelection | null>(null);
  const [selectingRegion, setSelectingRegion] = useState(false);
  const stopSelectingRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      stopSelectingRef.current?.();
      stopSelectingRef.current = null;
      // The outline lives in the viewer, not in the panel: closing the panel
      // (or leaving the project) would otherwise leave it on the image with
      // no way to remove it.
      clearRegionOverlay();
      setSelectingRegion(false);
      setRegionSelection(null);
    },
    [projectId],
  );

  const clearRegion = () => {
    clearRegionOverlay();
    setRegionSelection(null);
  };

  const toggleRegionSelection = () => {
    if (selectingRegion) {
      stopSelectingRef.current?.();
      stopSelectingRef.current = null;
      setSelectingRegion(false);
      return;
    }
    // A region is selected: the button removes it.
    if (regionSelection) {
      clearRegion();
      return;
    }
    setSelectingRegion(true);
    stopSelectingRef.current = selectRegion(
      viewer,
      (selection) => {
        stopSelectingRef.current = null;
        setSelectingRegion(false);
        setRegionSelection(selection);
      },
      () => {
        stopSelectingRef.current = null;
        setSelectingRegion(false);
      },
    );
  };

  /**
   * The selected region for a message on this canvas. A region of another
   * canvas no longer applies: it is removed.
   */
  const regionFor = (canvasId: string | undefined) => {
    const region =
      regionSelection && regionSelection.canvasId === canvasId
        ? regionSelection.region
        : undefined;
    if (regionSelection && !region) clearRegion();
    return region;
  };

  return {
    regionSelection,
    selectingRegion,
    toggleRegionSelection,
    clearRegion,
    regionFor,
  };
}
