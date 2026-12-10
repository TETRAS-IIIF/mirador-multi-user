import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { configure as configureTestingLibrary } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationsContent } from '../components/AnnotationsContent';

// These tests render the whole page: slow with coverage on CI.
vi.setConfig({ testTimeout: 30_000 });
configureTestingLibrary({ asyncUtilTimeout: 4_000 });

vi.mock('../../projects/hooks/useOpenProject', () => ({
  useOpenProject: () => ({
    openProject: vi.fn(),
    openModalConfirmReopenProject: false,
    setOpenModalConfirmReopenProject: vi.fn(),
    confirmForceOpen: vi.fn(),
    cancelForceOpen: vi.fn(),
  }),
}));

const Location = () => (
  <span data-testid="location">{useLocation().pathname}</span>
);

describe('the "choose a project" action', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the projects list without leaving the page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/search/facets')) {
          return Response.json({
            creators: [],
            tags: [],
            canvases: [],
            models: [],
            batches: [],
            drafts: 0,
            uncertainDrafts: 0,
          });
        }
        if (url.includes('/annotation/search')) {
          return Response.json({ items: [], total: 0, page: 0, pageSize: 50 });
        }
        return new Response('{}', { status: 404 });
      }),
    );
    const showProjects = vi.fn();
    renderWithProviders(
      <MemoryRouter initialEntries={['/app/my-projects']}>
        <Location />
        <Routes>
          <Route
            path="/app/my-projects"
            element={
              <AnnotationsContent
                userProjects={[]}
                setSelectedProjectId={() => undefined}
                handleSetMiradorState={() => undefined}
                showProjects={showProjects}
              />
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const speedDial = screen.getByRole('button', { name: 'Actions' });
    fireEvent.click(speedDial);
    const menu = screen.getByRole('menu');
    const [chooseProject] = within(menu).getAllByRole('menuitem');
    fireEvent.click(chooseProject);

    await waitFor(() => expect(showProjects).toHaveBeenCalledTimes(1));
    // The projects list is a state of the page, not a route of its own.
    expect(screen.getByTestId('location').textContent).toBe('/app/my-projects');
  });
});
