import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MiradorStore,
  useAutosave,
  useProjectSaveStatus,
} from './useProjectSaveStatus.ts';
import { useBeforeUnloadGuard } from '../../../utils/customHooks/useBeforeUnloadGuard.ts';

// A Redux-like store: every change replaces the slices it touches.
const makeStore = () => {
  let state: Record<string, unknown> = {
    windows: { w1: { canvasId: 'c1' } },
    viewers: { w1: { zoom: 1 } },
    manifests: {},
  };
  const listeners = new Set<() => void>();
  const store: MiradorStore & {
    set: (patch: Record<string, unknown>) => void;
  } = {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set: (patch) => {
      state = { ...state, ...patch };
      listeners.forEach((listener) => listener());
    },
  };
  return store;
};

describe('useProjectSaveStatus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const change = (store: ReturnType<typeof makeStore>, patch: object) => {
    act(() => {
      store.set(patch as Record<string, unknown>);
      vi.advanceTimersByTime(300);
    });
  };

  it('starts saved, turns dirty on a user change and saved again once undone', () => {
    const store = makeStore();
    const { result } = renderHook(() => useProjectSaveStatus(store));
    expect(result.current.status).toBe('saved');
    expect(result.current.lastSavedAt).toBeNull();

    change(store, { viewers: { w1: { zoom: 2 } } });
    expect(result.current.status).toBe('dirty');

    change(store, { viewers: { w1: { zoom: 1 } } });
    expect(result.current.status).toBe('saved');
  });

  it('ignores fetched data such as manifests', () => {
    const store = makeStore();
    const { result } = renderHook(() => useProjectSaveStatus(store));
    change(store, { manifests: { m1: { json: {} } } });
    expect(result.current.status).toBe('saved');
  });

  it('goes saving → saved, and keeps changes made while saving dirty', () => {
    const store = makeStore();
    const { result } = renderHook(() => useProjectSaveStatus(store));
    change(store, { viewers: { w1: { zoom: 2 } } });

    act(() => result.current.beginSave(store.getState()));
    expect(result.current.status).toBe('saving');

    change(store, { viewers: { w1: { zoom: 3 } } });
    expect(result.current.status).toBe('saving');

    act(() => result.current.endSave(true));
    expect(result.current.status).toBe('dirty');
    expect(result.current.lastSavedAt).not.toBeNull();

    act(() => result.current.beginSave(store.getState()));
    act(() => result.current.endSave(true));
    expect(result.current.status).toBe('saved');
  });

  it('shows the error until a save succeeds', () => {
    const store = makeStore();
    const { result } = renderHook(() => useProjectSaveStatus(store));
    change(store, { viewers: { w1: { zoom: 2 } } });

    act(() => result.current.beginSave(store.getState()));
    act(() => result.current.endSave(false));
    expect(result.current.status).toBe('error');

    change(store, { viewers: { w1: { zoom: 3 } } });
    expect(result.current.status).toBe('error');

    act(() => result.current.beginSave(store.getState()));
    act(() => result.current.endSave(true));
    expect(result.current.status).toBe('saved');
  });
});

describe('useAutosave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('calls the latest save function, not the first one', () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = renderHook(
      ({ save }) => useAutosave(save, true, 1000),
      { initialProps: { save: first } },
    );
    rerender({ save: latest });

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it('does nothing while disabled', () => {
    const save = vi.fn();
    renderHook(() => useAutosave(save, false, 1000));
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(save).not.toHaveBeenCalled();
  });
});

describe('useBeforeUnloadGuard', () => {
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('asks before leaving only while active', () => {
    const { rerender, unmount } = renderHook(
      ({ active }) => useBeforeUnloadGuard(active),
      { initialProps: { active: false } },
    );
    expect(leave()).toBe(false);

    rerender({ active: true });
    expect(leave()).toBe(true);

    rerender({ active: false });
    expect(leave()).toBe(false);

    rerender({ active: true });
    unmount();
    expect(leave()).toBe(false);
  });
});
