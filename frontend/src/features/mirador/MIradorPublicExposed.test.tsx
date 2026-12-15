import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import { MiradorPublicExposed } from './MIradorPublicExposed';
import { usePublishSettings } from '../../utils/customHooks/usePublishSettings';
import { getMiradorViewer } from './MiradorUtils';

vi.mock('mirador', () => ({
  default: { actions: { importMiradorState: vi.fn() } },
}));
vi.mock('./MiradorUtils.ts', () => ({
  MiradorMode: { SNAPSHOT: 'snapshot' },
  getMiradorViewer: vi.fn(() => ({ store: { dispatch: vi.fn() } })),
}));
vi.mock('../../utils/customHooks/usePublishSettings.ts', () => ({
  usePublishSettings: vi.fn(),
}));

const HASH = 'a1b2c3';

describe('MiradorPublicExposed', () => {
  beforeEach(() => {
    vi.mocked(getMiradorViewer).mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ workspace: {} }),
      })),
    );
    window.history.pushState({}, '', `/mirador/${HASH}/workspace.json`);
  });

  const publishOn = () =>
    vi.mocked(usePublishSettings).mockReturnValue({
      publishAllowed: true,
      exploreEnabled: false,
      isLoading: false,
    });

  it('says publishing is disabled and loads nothing', () => {
    vi.mocked(usePublishSettings).mockReturnValue({
      publishAllowed: false,
      exploreEnabled: false,
      isLoading: false,
    });
    renderWithProviders(<MiradorPublicExposed />);
    expect(
      screen.getByText('Publishing is disabled on this instance'),
    ).toBeTruthy();
    expect(document.getElementById('mirador')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the viewer when publishing is on', async () => {
    vi.mocked(usePublishSettings).mockReturnValue({
      publishAllowed: true,
      exploreEnabled: false,
      isLoading: false,
    });
    renderWithProviders(<MiradorPublicExposed />);
    expect(document.getElementById('mirador')).not.toBeNull();
    expect(
      screen.queryByText('Publishing is disabled on this instance'),
    ).toBeNull();
    await vi.waitFor(() => expect(getMiradorViewer).toHaveBeenCalled());
  });

  it('offers to report the snapshot on its public page', () => {
    vi.mocked(usePublishSettings).mockReturnValue({
      publishAllowed: true,
      exploreEnabled: false,
      isLoading: false,
    });
    window.history.pushState({}, '', '/mirador/abc123/workspace.json');
    try {
      renderWithProviders(<MiradorPublicExposed />);
      expect(screen.getByRole('button', { name: 'Report' })).toBeTruthy();
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('waits for the settings before loading anything', () => {
    vi.mocked(usePublishSettings).mockReturnValue({
      publishAllowed: true,
      exploreEnabled: false,
      isLoading: true,
    });
    renderWithProviders(<MiradorPublicExposed />);
    expect(document.getElementById('mirador')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reads the snapshot from the backend route, not the file server', async () => {
    publishOn();
    renderWithProviders(<MiradorPublicExposed />);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(
      `${import.meta.env.VITE_BACKEND_URL}/snapshots/${HASH}`,
    );
  });

  it('keeps old links working: the hash comes from /mirador/<hash>/workspace.json', async () => {
    publishOn();
    window.history.pushState({}, '', `/mirador/${HASH}/workspace.json?x=1`);
    renderWithProviders(<MiradorPublicExposed />);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toMatch(
      new RegExp(`/snapshots/${HASH}$`),
    );
  });

  it('says the snapshot is not available when the backend answers 404', async () => {
    publishOn();
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    } as Response);
    renderWithProviders(<MiradorPublicExposed />);
    expect(
      await screen.findByText(
        "This snapshot doesn't exist or is no longer available.",
      ),
    ).toBeTruthy();
    expect(getMiradorViewer).not.toHaveBeenCalled();
  });

  it('says loading failed on another error', async () => {
    publishOn();
    vi.mocked(fetch).mockRejectedValue(new Error('network'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWithProviders(<MiradorPublicExposed />);
    expect(
      await screen.findByText(
        'The snapshot could not be loaded. Please try again later.',
      ),
    ).toBeTruthy();
  });
});
