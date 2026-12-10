import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  configure as configureTestingLibrary,
  fireEvent,
  screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { Project } from '../../projects/types/types';
import { registerNavigator, runPageAction } from '../../assistant/uiBridge.ts';
import { registerDockOpener } from '../../assistant/manifestFormBridge.ts';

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

vi.mock('../../assistant/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../assistant/api')>()),
  isAssistantEnabled: () => true,
}));

const editor = [
  { id: 7, title: 'Project 7', rights: 'editor' },
] as unknown as Project[];
const reader = [
  { id: 8, title: 'Project 8', rights: 'reader' },
] as unknown as Project[];

/** A server with no annotation and no assistant run. */
const stubEmptyServer = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/annotation-batch/mine')) return Response.json([]);
      if (url.endsWith('/annotation/review-stats')) return Response.json([]);
      if (url.includes('/annotation/search/facets'))
        return Response.json({
          creators: [],
          tags: ['boat'],
          canvases: [],
          models: [],
          batches: [],
          drafts: 0,
          uncertainDrafts: 0,
        });
      return Response.json({ items: [], total: 0, page: 0, pageSize: 50 });
    }),
  );

const renderPage = (
  userProjects: Project[],
  { url = '/', showProjects = vi.fn() } = {},
) => {
  renderWithProviders(
    <MemoryRouter initialEntries={[url]}>
      <AnnotationsContent
        userProjects={userProjects}
        setSelectedProjectId={() => undefined}
        handleSetMiradorState={() => undefined}
        showProjects={showProjects}
      />
    </MemoryRouter>,
  );
  return showProjects;
};

describe('empty annotations page', () => {
  let unregister: () => void = () => undefined;
  beforeEach(() => {
    stubEmptyServer();
    unregister = registerNavigator({
      goToPage: () => undefined,
      currentPage: () => 'annotations',
    });
  });
  afterEach(() => {
    unregister();
    vi.unstubAllGlobals();
  });

  it('tells an editor what the page is for and leads to the projects', async () => {
    const showProjects = renderPage(editor);
    expect(
      await screen.findByText(/The annotations of all your projects/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go to my projects' }));
    expect(showProjects).toHaveBeenCalled();
  });

  it('gives a reader the sentence only, no button to annotate', async () => {
    renderPage(reader);
    expect(
      await screen.findByText(/projects shared with you are listed here/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Go to my projects' }),
    ).toBeNull();
  });

  it('offers to clear the filters when they hide everything', async () => {
    renderPage(editor);
    await screen.findByTestId('empty-state');
    await act(async () => {
      await runPageAction('set_page_filters', {
        page: 'annotations',
        tags: ['boat'],
      });
    });
    expect(
      await screen.findByText('No annotation matches these filters.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(
      await screen.findByText(/The annotations of all your projects/),
    ).toBeInTheDocument();
  });

  it('explains the review queue and goes back to all annotations', async () => {
    renderPage(editor, { url: '/?tab=review' });
    expect(
      await screen.findByText(/Drafts written by the assistant wait here/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'See all annotations' }),
    );
    expect(
      await screen.findByText(/The annotations of all your projects/),
    ).toBeInTheDocument();
  });

  it('explains the assistant runs and opens the assistant', async () => {
    const openDock = vi.fn();
    const unregisterDock = registerDockOpener(openDock);
    renderPage(editor);
    fireEvent.click(await screen.findByTestId('runs-tab'));
    expect(
      await screen.findByText(/Each time the assistant writes annotations/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ask the assistant' }));
    expect(openDock).toHaveBeenCalled();
    unregisterDock();
  });
});
