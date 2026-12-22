import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';

const state = { manifests: { 'https://m': { json: { label: 'M' } } } };
const instance = {
  store: { getState: () => state, dispatch: vi.fn() },
  unmount: vi.fn(),
};

vi.mock('mirador', () => ({
  default: { actions: { importMiradorState: () => ({ type: 'IMPORT' }) } },
}));
vi.mock('@fontsource/roboto/300.css', () => ({}));
vi.mock('@fontsource/roboto/400.css', () => ({}));
vi.mock('@fontsource/roboto/500.css', () => ({}));
vi.mock('@fontsource/roboto/700.css', () => ({}));
vi.mock('./style/mirador.css', () => ({}));
vi.mock('./adapter/MMUAdapter', () => ({ default: vi.fn() }));
vi.mock('./MiradorUtils.ts', () => ({
  getMiradorViewer: () => instance,
  MiradorMode: { WORKSPACE_EDITOR: 'editor', WORKSPACE_READER: 'reader' },
}));
vi.mock('../annotations/pendingAnnotation', () => ({
  takePendingAnnotation: () => null,
}));
vi.mock('../assistant/viewerBridge', () => ({
  showAnnotationWhenReady: vi.fn(),
}));
vi.mock('./realtimeSession.ts', () => ({
  startRealtimeSession: vi.fn(() => () => {}),
}));

import MiradorViewer, { type MiradorViewerHandle } from './Mirador';

describe('MiradorViewer', () => {
  it('keeps the Mirador instance as the viewer when the project is saved', () => {
    const setViewer = vi.fn();
    const ref = createRef<MiradorViewerHandle>();
    render(
      <MiradorViewer
        ref={ref}
        HandleSetIsRunning={vi.fn()}
        language="en"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- minimal saved state
        miradorState={{ config: {} } as any}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- minimal project
        project={{ id: 1, title: 'P' } as any}
        saveMiradorState={vi.fn()}
        setMiradorState={vi.fn()}
        setViewer={setViewer}
        viewer={undefined}
        useEditionPlugins
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- minimal user
        user={{ name: 'u' } as any}
      />,
    );
    expect(setViewer).toHaveBeenLastCalledWith(instance);

    // The autosave reads the state through the handle.
    let saved: unknown;
    act(() => {
      saved = ref.current!.setViewer();
    });

    expect(saved).toBe(state);
    expect(setViewer).toHaveBeenCalledTimes(1);
    expect(setViewer).toHaveBeenLastCalledWith(instance);
  });
});
