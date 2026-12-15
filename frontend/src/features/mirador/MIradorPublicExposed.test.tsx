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

describe('MiradorPublicExposed', () => {
  beforeEach(() => {
    vi.mocked(getMiradorViewer).mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ json: async () => ({ workspace: {} }) })),
    );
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
});
