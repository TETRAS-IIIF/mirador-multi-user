import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('mirador', () => ({
  getConfig: (state: { config: object }) => state.config,
  getVisibleCanvasIds: () => ['c1'],
  receiveAnnotation: (canvasId: string, pageId: string, json: unknown) => ({
    type: 'RECEIVE_ANNOTATION',
    canvasId,
    pageId,
    json,
  }),
}));
vi.mock('../api/gettingAnnotationPage.ts', () => ({
  gettingAnnotationPage: vi.fn(),
}));
vi.mock('../api/annotationApi.ts', () => ({
  getPageVersions: vi.fn(),
}));
vi.mock('../../assistant/draftsState.ts', () => ({
  getShowDrafts: vi.fn(() => false),
}));

import { gettingAnnotationPage } from '../api/gettingAnnotationPage.ts';
import { getPageVersions } from '../api/annotationApi.ts';
import { getShowDrafts } from '../../assistant/draftsState.ts';
import {
  isEditing,
  LIVE_REFRESH_MS,
  liveRefreshPlugin,
  newKnownVersions,
  pageFingerprint,
  refreshChanged,
} from './liveRefreshPlugin.tsx';

const page = (...ids: string[]) => ({
  id: 'c1/annotationPage',
  type: 'AnnotationPage',
  items: ids.map((id) => ({ id })),
});
const served = (json: object) =>
  vi.mocked(gettingAnnotationPage).mockResolvedValue([{ content: json }]);
/** Version tokens the fake server answers, by page id. */
let tokens: Record<string, string> = {};

describe('live refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tokens = {};
    vi.mocked(getShowDrafts).mockReturnValue(false);
    vi.mocked(getPageVersions).mockImplementation(async (_p, ids) =>
      Object.fromEntries(
        ids.filter((id) => id in tokens).map((id) => [id, tokens[id]]),
      ),
    );
  });

  it('polls every 60 s as the safety net behind the realtime events', () => {
    expect(LIVE_REFRESH_MS).toBe(60000);
  });

  it('tells pages apart by their annotations', () => {
    expect(pageFingerprint(page('a'))).toBe(pageFingerprint(page('a')));
    expect(pageFingerprint(page('a'))).not.toBe(
      pageFingerprint(page('a', 'b')),
    );
    expect(pageFingerprint(undefined)).toBe(pageFingerprint({ items: [] }));
  });

  it('knows when an annotation editor is open in the window', () => {
    const state = {
      windows: { w1: { companionWindowIds: ['cw1'] }, w2: {} },
      companionWindows: { cw1: { content: 'annotationCreation' } },
    };
    expect(isEditing(state, 'w1')).toBe(true);
    expect(isEditing(state, 'w2')).toBe(false);
    state.companionWindows.cw1.content = 'annotations';
    expect(isEditing(state, 'w1')).toBe(false);
  });

  it('updates the viewer only when the page changed', async () => {
    const dispatch = vi.fn();
    served(page('a'));
    await refreshChanged(dispatch, 7, ['c1'], { c1: page('a') });
    expect(dispatch).not.toHaveBeenCalled();

    served(page('a', 'b'));
    await refreshChanged(dispatch, 7, ['c1'], { c1: page('a') });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        canvasId: 'c1',
        pageId: 'c1/annotationPage',
        json: page('a', 'b'),
      }),
    );
  });

  it('re-reads a page only when its version token moved', async () => {
    const dispatch = vi.fn();
    const known = newKnownVersions();
    tokens = { 'c1/annotationPage': 'v1' };
    served(page('a'));
    // First sight: read once, nothing new to show.
    await refreshChanged(dispatch, 7, ['c1'], { c1: page('a') }, known);
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(1);
    await refreshChanged(dispatch, 7, ['c1'], { c1: page('a') }, known);
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();

    tokens = { 'c1/annotationPage': 'v2' };
    served(page('a', 'b'));
    await refreshChanged(dispatch, 7, ['c1'], { c1: page('a') }, known);
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledTimes(1);

    // Every annotation deleted: the token goes away, the page is re-read.
    tokens = {};
    served(page());
    await refreshChanged(dispatch, 7, ['c1'], { c1: page('a', 'b') }, known);
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(3);
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ json: page() }),
    );
  });

  it('asks for drafts as the switch says, and starts over when it flips', async () => {
    const dispatch = vi.fn();
    const known = newKnownVersions();
    tokens = { 'c1/annotationPage': 'v1' };
    served(page('a'));
    await refreshChanged(dispatch, 7, ['c1'], { c1: page('a') }, known);
    expect(getPageVersions).toHaveBeenLastCalledWith(
      7,
      ['c1/annotationPage'],
      false,
    );
    vi.mocked(getShowDrafts).mockReturnValue(true);
    await refreshChanged(dispatch, 7, ['c1'], { c1: page('a') }, known);
    expect(getPageVersions).toHaveBeenLastCalledWith(
      7,
      ['c1/annotationPage'],
      true,
    );
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(2);
    expect(gettingAnnotationPage).toHaveBeenLastCalledWith(
      'c1/annotationPage',
      7,
      true,
    );
  });

  it('asks for at most 50 pages per call', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `c${i}`);
    served(page());
    await refreshChanged(vi.fn(), 7, ids, {});
    expect(
      vi.mocked(getPageVersions).mock.calls.map(([, pages]) => pages.length),
    ).toEqual([50, 50, 20]);
  });

  /**
   * Before: every tick re-read every visible page in full (2 canvases, 20
   * ticks: 40 page reads). Now: one small version request per tick, and a
   * page read only on first sight or when someone saved.
   */
  it('cuts the requests of an idle viewer to one small call per tick', async () => {
    const dispatch = vi.fn();
    const known = newKnownVersions();
    const canvases = ['c1', 'c2'];
    tokens = { 'c1/annotationPage': 'v1', 'c2/annotationPage': 'v1' };
    served(page('a'));
    const stored = { c1: page('a'), c2: page('a') };
    for (let tick = 0; tick < 20; tick += 1) {
      if (tick === 10) tokens['c2/annotationPage'] = 'v2'; // someone saved
      await refreshChanged(dispatch, 7, canvases, stored, known);
    }
    expect(getPageVersions).toHaveBeenCalledTimes(20);
    // 2 first reads + 1 after the save, instead of 40.
    expect(gettingAnnotationPage).toHaveBeenCalledTimes(3);
  });

  describe('the plugin', () => {
    const LiveRefresh = liveRefreshPlugin.component;
    const props = {
      projectId: 7,
      canvasIds: ['c1'],
      editing: false,
      pages: { c1: page('a') },
    };

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const tick = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_REFRESH_MS);
      });

    it('polls the visible canvases and applies what others saved', async () => {
      const dispatch = vi.fn();
      served(page('a', 'b'));
      render(<LiveRefresh {...props} dispatch={dispatch} />);
      expect(gettingAnnotationPage).not.toHaveBeenCalled();
      await tick();
      expect(gettingAnnotationPage).toHaveBeenCalledWith(
        'c1/annotationPage',
        7,
        expect.any(Boolean),
      );
      expect(dispatch).toHaveBeenCalledTimes(1);
      // Nothing new on the server: only the version check.
      await tick();
      expect(getPageVersions).toHaveBeenCalledTimes(2);
      expect(gettingAnnotationPage).toHaveBeenCalledTimes(1);
    });

    it('pauses while an annotation is edited', async () => {
      const dispatch = vi.fn();
      served(page('a', 'b'));
      const view = render(
        <LiveRefresh {...props} editing dispatch={dispatch} />,
      );
      await tick();
      expect(gettingAnnotationPage).not.toHaveBeenCalled();
      // Editor closed: next tick refreshes, without restarting the timer.
      view.rerender(<LiveRefresh {...props} dispatch={dispatch} />);
      await tick();
      expect(dispatch).toHaveBeenCalledTimes(1);
    });

    it('does nothing while the tab is hidden, or without a project', async () => {
      const dispatch = vi.fn();
      const visibility = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('hidden');
      render(<LiveRefresh {...props} dispatch={dispatch} />);
      await tick();
      expect(gettingAnnotationPage).not.toHaveBeenCalled();
      visibility.mockRestore();

      render(<LiveRefresh {...props} projectId={0} dispatch={dispatch} />);
      await tick();
      // Only the first plugin (now visible) polled.
      expect(gettingAnnotationPage).toHaveBeenCalledTimes(1);
    });

    it('stops polling when unmounted', async () => {
      const dispatch = vi.fn();
      served(page('a'));
      const view = render(<LiveRefresh {...props} dispatch={dispatch} />);
      view.unmount();
      await tick();
      expect(gettingAnnotationPage).not.toHaveBeenCalled();
    });
  });
});
