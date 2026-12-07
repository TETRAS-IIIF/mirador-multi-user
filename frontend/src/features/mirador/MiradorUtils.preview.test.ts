import { describe, expect, it, vi } from 'vitest';

const viewer = vi.hoisted(() => vi.fn(() => ({ unmount: vi.fn() })));
vi.mock('mirador', () => ({ default: { viewer } }));
vi.mock('mirador-annotation-editor', () => ({ default: ['editor'] }));
vi.mock('mirador-mltools-plugin-mmu', () => ({ default: 'mltools' }));
vi.mock('./adapter/MMUAdapter', () => ({ default: vi.fn() }));
vi.mock('./plugins/draftsPlugins.tsx', () => ({ draftsPlugins: ['drafts'] }));
vi.mock('./plugins/liveRefreshPlugin.tsx', () => ({
  liveRefreshPlugin: 'liveRefresh',
}));

import { getMiradorViewer, MiradorMode } from './MiradorUtils.ts';

describe('Mirador preview of a manifest', () => {
  it('shows the given JSON read-only: no plugin, no adapter, no fetch', () => {
    const manifest = { id: 'https://files/x/m.json/', type: 'Manifest' };
    getMiradorViewer(MiradorMode.PREVIEW, 'box', 'fr', { manifest });
    expect(viewer).toHaveBeenCalledTimes(1);
    const [config, plugins] = viewer.mock.calls[0] as unknown as [
      Record<string, any>,
      unknown[],
    ];
    expect(plugins).toEqual([]);
    expect(config.id).toBe('box');
    expect(config.language).toBe('fr');
    // The manifest is handed to the window, so Mirador does not fetch it.
    expect(config.windows).toEqual([
      { manifestId: 'https://files/x/m.json/', manifest },
    ]);
    expect(config.annotation).toBeUndefined();
    expect(config.workspaceControlPanel).toEqual({ enabled: false });
    expect(config.window.allowClose).toBe(false);
  });

  it('gives a manifest without id a placeholder one', () => {
    viewer.mockClear();
    getMiradorViewer(MiradorMode.PREVIEW, 'box', 'en', { manifest: {} });
    const [config] = viewer.mock.calls[0] as unknown as [Record<string, any>];
    expect(config.windows[0].manifestId).toBe('mmu-manifest-preview');
  });
});
