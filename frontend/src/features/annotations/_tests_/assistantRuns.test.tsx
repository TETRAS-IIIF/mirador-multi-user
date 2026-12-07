import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { Project } from '../../projects/types/types';
import { configure as configureTestingLibrary } from '@testing-library/react';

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

const run = {
  id: 12,
  projectId: 7,
  kind: 'describe',
  title: 'Figures of the codex' as string | null,
  model: 'claude-opus-5-5',
  instructions: 'Describe every figure',
  status: 'done',
  createdAt: '2026-11-29T10:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.000Z',
  createdById: 3,
  scope: null,
  proposedCount: 10,
  inputTokens: 0,
  outputTokens: 0,
  counts: { draft: 4, published: 5, editedByHuman: 2, rejected: 1 },
};

type Call = { url: string; method: string; body?: string };

const setup = () => {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body as string | undefined });
      if (method === 'PATCH' && url.endsWith('/annotation-batch/12')) {
        const { title } = JSON.parse(String(init?.body));
        run.title = title || null;
        return Response.json(run);
      }
      if (url.endsWith('/annotation-batch/mine')) return Response.json([run]);
      if (url.endsWith('/annotation/review-stats')) {
        return Response.json([
          {
            model: 'claude-opus-5-5',
            accepted: 3,
            edited: 2,
            waiting: 4,
            rejected: 5,
            reasons: { wrong_text: 4, none: 1 },
          },
        ]);
      }
      if (url.includes('/revert?') && url.includes('dryRun=true')) {
        return Response.json({
          deleted: 0,
          wouldDelete: 8,
          keptHumanEdited: 2,
        });
      }
      if (url.includes('/revert?')) {
        return Response.json({ deleted: 10, keptHumanEdited: 0 });
      }
      if (url.endsWith('/12/accept')) return Response.json({ accepted: 4 });
      if (url.includes('/search/facets')) {
        return Response.json({
          creators: [],
          tags: [],
          canvases: [],
          models: [],
          batches: [],
          drafts: 4,
          uncertainDrafts: 0,
        });
      }
      return Response.json({ items: [], total: 0, page: 0, pageSize: 50 });
    }),
  );
  renderWithProviders(
    <MemoryRouter>
      <AnnotationsContent
        userProjects={[
          { id: 7, title: 'Seven', rights: 'editor' } as unknown as Project,
        ]}
        setSelectedProjectId={() => undefined}
        handleSetMiradorState={() => undefined}
        showProjects={() => undefined}
      />
    </MemoryRouter>,
  );
  return calls;
};

const openRuns = async () => {
  fireEvent.click(await screen.findByTestId('runs-tab'));
  return screen.findByTestId('assistant-run');
};

describe('assistant runs', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the quality per model above the runs', async () => {
    setup();
    await openRuns();
    const stats = await screen.findByTestId('review-stats');
    const cells = within(stats)
      .getAllByRole('cell')
      .map((c) => c.textContent);
    // 5 kept out of 10 reviewed.
    expect(cells).toContain('50 %');
    expect(stats.textContent).toContain('Wrong or inaccurate text · 4');
    expect(stats.textContent).toContain('No reason given · 1');
  });

  it('shows what became of each run', async () => {
    setup();
    const card = await openRuns();
    expect(card.textContent).toContain('Figures of the codex · #12 · ');
    expect(card.textContent).toContain('Seven');
    expect(card.textContent).toContain('10 proposed');
    const counts = within(card).getByTestId('run-counts').textContent;
    expect(counts).toContain('3 accepted');
    expect(counts).toContain('2 edited');
    expect(counts).toContain('4 waiting');
    expect(counts).toContain('1 rejected');
  });

  it('renames a run; an empty name shows its kind', async () => {
    const calls = setup();
    const card = await openRuns();
    fireEvent.click(within(card).getByRole('button', { name: 'Rename' }));
    const field = within(card).getByLabelText('Name');
    expect(field).toHaveValue('Figures of the codex');
    fireEvent.change(field, { target: { value: 'Census' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() =>
      expect(screen.getByTestId('assistant-run').textContent).toContain(
        'Census · #12',
      ),
    );
    expect(calls.find((c) => c.method === 'PATCH')?.body).toBe(
      JSON.stringify({ title: 'Census' }),
    );

    fireEvent.click(
      within(screen.getByTestId('assistant-run')).getByRole('button', {
        name: 'Rename',
      }),
    );
    const again = within(screen.getByTestId('assistant-run')).getByLabelText(
      'Name',
    );
    fireEvent.change(again, { target: { value: '' } });
    fireEvent.keyDown(again, { key: 'Enter' });
    await waitFor(() =>
      expect(screen.getByTestId('assistant-run').textContent).toContain(
        'describe · #12',
      ),
    );
    run.title = 'Figures of the codex';
  });

  it('reviews the drafts of a run in the To review tab', async () => {
    const calls = setup();
    const card = await openRuns();
    fireEvent.click(
      within(card).getByRole('button', { name: 'Review 4 drafts' }),
    );
    await waitFor(() => {
      const last = calls
        .filter((c) => c.url.includes('/annotation/search?'))
        .at(-1)!;
      expect(last.url).toContain('status=draft');
      expect(last.url).toContain('batchId=12');
    });
    expect(screen.queryByTestId('assistant-run')).toBeNull();
  });

  it('accepts the rest after asking', async () => {
    const calls = setup();
    const card = await openRuns();
    fireEvent.click(
      within(card).getByRole('button', { name: 'Accept the rest (4)' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(calls.some((c) => c.url.endsWith('/12/accept'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept' }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'POST' && c.url.endsWith('/12/accept')),
      ).toBe(true),
    );
  });

  it('counts first, then reverts, keeping edited ones unless asked', async () => {
    const calls = setup();
    const card = await openRuns();
    fireEvent.click(
      within(card).getByRole('button', { name: 'Revert the run' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('8 annotations written by this run');
    fireEvent.click(
      within(dialog).getByLabelText(
        'Also delete the 2 annotations a person edited',
      ),
    );
    expect(dialog.textContent).toContain('10 annotations written by this run');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Revert the run' }),
    );
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'POST' &&
            c.url.includes('/12/revert?force=true&dryRun=false'),
        ),
      ).toBe(true),
    );
  });
});
