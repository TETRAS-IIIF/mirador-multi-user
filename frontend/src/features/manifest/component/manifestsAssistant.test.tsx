import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { configure as configureTestingLibrary } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';

// The whole page renders: slow with coverage on CI.
vi.setConfig({ testTimeout: 30_000 });
configureTestingLibrary({ asyncUtilTimeout: 4_000 });

vi.mock('../../assistant/api.ts', async () => ({
  ...(await vi.importActual<object>('../../assistant/api.ts')),
  isAssistantEnabled: () => true,
}));
vi.mock('../../../utils/customHooks/useAdminSettings.ts', () => ({
  useAdminSettings: () => ({
    data: { mutableSettings: [], unMutableSettings: [] },
  }),
}));

import { AllManifests } from './AllManifests';
import {
  getManifestForm,
  registerDockOpener,
  setManifestForm,
} from '../../assistant/manifestFormBridge';
import type { Manifest } from '../types/types';
import type { User } from '../../auth/types/types';

const manifest = {
  id: 7,
  title: 'Codex Xolotl',
  description: '10 canvases',
  origin: 'create',
  rights: 'admin',
  path: 'm.json',
  hash: 'h7',
  idCreator: 1,
  created_at: '2026-11-28T10:00:00.000Z',
  updated_at: '2026-11-28T10:00:00.000Z',
  metadata: {},
} as unknown as Manifest;

const renderPage = () =>
  renderWithProviders(
    <MemoryRouter>
      <div id="mmu-page-column">
        <AllManifests
          user={{ id: 1, name: 'me' } as unknown as User}
          fetchManifestForUser={() => undefined}
          manifests={[manifest]}
        />
      </div>
    </MemoryRouter>,
  );

describe('Manifests page and the assistant dock', () => {
  const openDock = vi.fn();
  let unregister = () => undefined as void;
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json([])),
    );
    openDock.mockClear();
    unregister = registerDockOpener(openDock);
    setManifestForm(null);
  });
  afterEach(() => {
    unregister();
    vi.unstubAllGlobals();
  });

  it('has no "Edit with the assistant" button on the rows', async () => {
    renderPage();
    await screen.findByText('Codex Xolotl');
    // Neither the label nor its key (removed from the translations).
    expect(
      screen.queryByLabelText(/edit with the assistant|editWithAssistant/i),
    ).toBeNull();
  });

  it('any edit dialog gets the assistant, without opening the dock, and lets go when it closes', async () => {
    renderPage();
    await screen.findByText('Codex Xolotl');
    fireEvent.click(screen.getByLabelText('Edit manifest'));
    await waitFor(() =>
      expect(getManifestForm()).toMatchObject({
        page: 'manifest-edit',
        mmuManifestId: 7,
        title: 'Codex Xolotl',
      }),
    );
    expect(openDock).not.toHaveBeenCalled();
    // The dialog opens in the page column, beside the dock.
    const column = document.getElementById('mmu-page-column')!;
    expect(column.querySelector('.MuiModal-root')).not.toBeNull();

    fireEvent.click(screen.getByLabelText('Edit manifest'));
    await waitFor(() => expect(getManifestForm()).toBeNull());
  });

  it('keeps the edit dialog reachable by screen readers, and only the page around it hidden', async () => {
    renderPage();
    await screen.findByText('Codex Xolotl');
    const editButton = screen.getByLabelText('Edit manifest');
    fireEvent.click(editButton);
    await waitFor(() => expect(getManifestForm()).not.toBeNull());

    // Its controls are in the accessibility tree (no `hidden` option).
    const dialog = document.querySelector<HTMLElement>(
      '#mmu-page-column > .MuiModal-root',
    )!;
    expect(dialog).not.toBeNull();
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(0);
    for (let node: HTMLElement | null = dialog; node; node = node.parentElement)
      expect(node).not.toHaveAttribute('aria-hidden', 'true');
    // The page behind it is hidden.
    expect(editButton.closest('[aria-hidden="true"]')).not.toBeNull();
  });
});
