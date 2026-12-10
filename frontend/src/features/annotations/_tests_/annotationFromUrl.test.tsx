import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('../../mirador/api/annotationApi.ts', () => ({
  getAnnotation: vi.fn(),
}));
vi.mock('../../assistant/viewerBridge.ts', () => ({
  showAnnotationWhenReady: vi.fn(),
}));
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn() }),
}));

import toast from 'react-hot-toast';
import { getAnnotation } from '../../mirador/api/annotationApi.ts';
import { showAnnotationWhenReady } from '../../assistant/viewerBridge.ts';
import { useAnnotationFromUrl } from '../hooks/useAnnotationFromUrl.ts';

const viewer = { store: {} };
const row = {
  id: 'https://ex.org/anno/1',
  annotationPageId: 'https://ex.org/canvas/2/annotationPage',
  content: { target: 'https://ex.org/canvas/2#xywh=1,2,3,4' },
};

describe('?annotation= on a project URL', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the annotation once its project is open, once per URL', async () => {
    vi.mocked(getAnnotation).mockResolvedValue(row as never);
    const { rerender } = renderHook((props) => useAnnotationFromUrl(props), {
      initialProps: {
        annotationId: row.id,
        routeProjectId: 4,
        openProjectId: undefined as number | undefined,
        viewer,
      },
    });
    // Not open yet: nothing asked.
    expect(getAnnotation).not.toHaveBeenCalled();

    rerender({
      annotationId: row.id,
      routeProjectId: 4,
      openProjectId: 4,
      viewer,
    });
    await waitFor(() =>
      expect(showAnnotationWhenReady).toHaveBeenCalledWith(viewer, {
        id: row.id,
        canvasId: 'https://ex.org/canvas/2',
        target: row.content.target,
      }),
    );
    expect(getAnnotation).toHaveBeenCalledWith(4, row.id);

    // Another render of the same URL: not again.
    rerender({
      annotationId: row.id,
      routeProjectId: 4,
      openProjectId: 4,
      viewer: { store: {} },
    });
    expect(getAnnotation).toHaveBeenCalledTimes(1);
  });

  it('says so when the annotation is gone', async () => {
    vi.mocked(getAnnotation).mockRejectedValue(new Error('404'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderHook(() =>
      useAnnotationFromUrl({
        annotationId: 'gone',
        routeProjectId: 4,
        openProjectId: 4,
        viewer,
      }),
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(showAnnotationWhenReady).not.toHaveBeenCalled();
  });
});
