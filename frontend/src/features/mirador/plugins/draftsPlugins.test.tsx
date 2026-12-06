import { describe, expect, it, vi } from 'vitest';

vi.mock('mirador', () => ({
  getConfig: () => ({ projectId: 7 }),
  getVisibleCanvasIds: () => ['https://example.org/canvas/1'],
  receiveAnnotation: () => ({ type: 'RECEIVE' }),
}));

const { draftsPlugins } = await import('./draftsPlugins.tsx');

describe('drafts plugins', () => {
  it('add only the "Show drafts" switch to the window menu, no top-bar button', () => {
    expect(draftsPlugins.map((p) => [p.mode, p.target])).toEqual([
      ['add', 'WindowTopBarPluginMenu'],
    ]);
  });

  it('give the switch the project and the visible canvases', () => {
    expect(draftsPlugins[0].mapStateToProps({}, { windowId: 'w' })).toEqual({
      projectId: 7,
      canvasIds: ['https://example.org/canvas/1'],
    });
  });
});
