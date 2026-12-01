import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const bridge = vi.hoisted(() => ({
  clearRegionOverlay: vi.fn(),
  selectRegion: vi.fn(),
}));
vi.mock('./viewerBridge.ts', () => bridge);

import { useRegionSelection } from './useRegionSelection.ts';

const region = { x: 1, y: 2, w: 3, h: 4 };

describe('useRegionSelection', () => {
  beforeEach(() => vi.clearAllMocks());

  it('selects a region, keeps it on its canvas, drops it elsewhere', () => {
    const stop = vi.fn();
    bridge.selectRegion.mockReturnValue(stop);
    const { result } = renderHook(() => useRegionSelection({}, 1));

    act(() => result.current.toggleRegionSelection());
    expect(result.current.selectingRegion).toBe(true);
    const [, onSelect] = bridge.selectRegion.mock.calls[0];
    act(() => onSelect({ canvasId: 'c1', region }));
    expect(result.current.selectingRegion).toBe(false);
    expect(result.current.regionSelection).toEqual({ canvasId: 'c1', region });

    expect(result.current.regionFor('c1')).toEqual(region);
    expect(bridge.clearRegionOverlay).not.toHaveBeenCalled();
    let other: unknown;
    act(() => {
      other = result.current.regionFor('c2');
    });
    expect(other).toBeUndefined();
    expect(bridge.clearRegionOverlay).toHaveBeenCalledTimes(1);
    expect(result.current.regionSelection).toBeNull();
  });

  it('cancels a selection in progress, and cleans up on unmount', () => {
    const stop = vi.fn();
    bridge.selectRegion.mockReturnValue(stop);
    const { result, unmount } = renderHook(() => useRegionSelection({}, 1));
    act(() => result.current.toggleRegionSelection());
    act(() => result.current.toggleRegionSelection());
    expect(stop).toHaveBeenCalledTimes(1);
    expect(result.current.selectingRegion).toBe(false);
    unmount();
    expect(bridge.clearRegionOverlay).toHaveBeenCalledTimes(1);
  });
});
