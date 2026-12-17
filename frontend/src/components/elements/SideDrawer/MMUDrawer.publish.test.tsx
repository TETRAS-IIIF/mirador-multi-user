import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { MMUDrawer } from './MMUDrawer';
import { usePublishSettings } from '../../../utils/customHooks/usePublishSettings.ts';
import { Project } from '../../../features/projects/types/types.ts';
import { User } from '../../../features/auth/types/types.ts';

vi.mock('../../../utils/customHooks/usePublishSettings.ts', () => ({
  usePublishSettings: vi.fn(),
}));

const renderDrawer = (publishAllowed: boolean) => {
  vi.mocked(usePublishSettings).mockReturnValue({
    publishAllowed,
    exploreEnabled: false,
    isLoading: false,
  });
  renderWithProviders(
    <MemoryRouter>
      <MMUDrawer
        handleChangeContent={vi.fn()}
        setShowSignOutModal={vi.fn()}
        projectSelected={{ id: 1, title: 'Project' } as Project}
        saveProject={vi.fn()}
        saveStatus="saved"
        lastSavedAt={null}
        selectedContent="projects"
        user={{ id: 1, _isAdmin: false } as User}
        handleGenerateSnapshot={vi.fn()}
      />
    </MemoryRouter>,
  );
};

describe('MMUDrawer: generate snapshot entry', () => {
  it('is shown when publishing is on', () => {
    renderDrawer(true);
    expect(screen.getByText('Publish a snapshot')).toBeTruthy();
  });

  it('is hidden when publishing is off', () => {
    renderDrawer(false);
    expect(screen.queryByText('Publish a snapshot')).toBeNull();
  });
});
