import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

vi.mock('mirador', () => ({
  addCompanionWindow: () => ({ type: 'ADD_CW' }),
  hoverAnnotation: () => ({ type: 'HOVER' }),
  receiveAnnotation: () => ({ type: 'RECEIVE' }),
  setCanvas: () => ({ type: 'SET_CANVAS' }),
  OSDReferences: { get: () => undefined },
}));
vi.mock('../mirador/api/gettingAnnotationPage.ts', () => ({
  gettingAnnotationPage: vi.fn(async () => []),
}));
vi.mock('react-hot-toast', () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  });
  return { default: toast };
});
// The review queue and a batch's outcome load from MMU: stand-ins here.
vi.mock('./components/DraftReviewDialog.tsx', () => ({
  DraftReviewDialog: ({
    open,
    initialFilters,
  }: {
    open: boolean;
    initialFilters?: { batch?: string };
  }) =>
    open ? (
      <div
        data-testid="review-dialog"
        data-batch={initialFilters?.batch ?? ''}
      />
    ) : null,
}));
vi.mock('./components/BatchOutcome.tsx', () => ({ BatchOutcome: () => null }));
vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<object>('./api.ts');
  return {
    ...actual,
    streamChat: vi.fn(),
    getCurrentConversation: vi.fn(async () => ({
      conversationId: null,
      title: null,
      messages: [],
    })),
    getMyUsage: vi.fn(async () => null),
    getModels: vi.fn(async () => null),
    listRuns: vi.fn(async () => []),
    followRun: vi.fn(async () => undefined),
    stopRun: vi.fn(async () => ({})),
    renameRun: vi.fn(),
    estimateJob: vi.fn(),
    startJob: vi.fn(),
  };
});

import toast from 'react-hot-toast';
import * as api from './api.ts';
import {
  applyJobEvent,
  formatUsd,
  newJob,
  workspaceManifests,
} from './jobs.ts';
import { JobDialog } from './components/JobDialog.tsx';
import { AssistantPanel } from './components/AssistantPanel.tsx';
import { useProjectReviewRoute } from './useProjectReviewRoute.ts';
import { MemoryRouter, useLocation } from 'react-router-dom';

const MANIFEST = 'https://example.org/manifest.json';
const C1 = 'https://example.org/canvas/1';

const viewer = {
  store: {
    dispatch: vi.fn(),
    getState: () => ({
      manifests: {
        [MANIFEST]: { json: { label: { en: ['Codex Xolotl'] } } },
        'https://example.org/loading.json': { isFetching: true },
      },
      windows: { w1: { manifestId: MANIFEST, canvasId: C1 } },
      workspace: { windowIds: ['w1'], focusedWindowId: 'w1' },
    }),
  },
};

const estimate = {
  model: 'claude-opus-5-5',
  manifestLabel: 'Codex Xolotl',
  canvases: [
    { id: C1, label: 'f. 1' },
    { id: 'https://example.org/canvas/2', label: 'f. 2' },
    { id: 'https://example.org/canvas/3', label: 'f. 3' },
  ],
  perCanvasUsd: 0.5,
  costUsd: 1.5,
};

/** Picks a value in an MUI select (TextField select). */
const choose = (label: string, option: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox')).getByText(option));
};

describe('job helpers', () => {
  it('lists the manifests loaded in Mirador, with their label', () => {
    expect(workspaceManifests(viewer)).toEqual([
      { id: MANIFEST, label: 'Codex Xolotl' },
    ]);
  });

  it('follows a job from its events', () => {
    let job = newJob('r1', 'Codex');
    job = applyJobEvent(job, {
      type: 'progress',
      done: 1,
      total: 3,
      label: 'f. 2',
    });
    job = applyJobEvent(job, {
      type: 'draft',
      annotationId: 'a',
      annotationPageId: 'p',
      canvasId: C1,
      batchId: 1,
      annotation: {},
      cropUrl: null,
    });
    job = applyJobEvent(job, { type: 'done', stopReason: 'cancelled' });
    expect(job).toMatchObject({
      done: 1,
      total: 3,
      label: 'f. 2',
      drafts: 1,
      finished: true,
      stopReason: 'cancelled',
    });
  });

  it("keeps the job's running cost from its usage events", () => {
    const usage = (costUsd: number): api.AssistantEvent => ({
      type: 'usage',
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      costUsd,
    });
    let job = newJob('r1', 'Codex', 1.5);
    expect(job).toMatchObject({ costUsd: 0, estimateUsd: 1.5 });
    // Each event carries the job's total so far.
    job = applyJobEvent(job, usage(0.12));
    job = applyJobEvent(job, usage(0.3071));
    expect(job.costUsd).toBe(0.3071);
    expect(formatUsd(job.costUsd ?? 0)).toBe('0.31');
  });
});

describe('JobDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.estimateJob).mockResolvedValue(estimate);
    vi.mocked(api.startJob).mockResolvedValue({ runId: 'job-1' });
  });

  const renderDialog = (onStarted = vi.fn(), onClose = vi.fn()) => {
    render(
      <JobDialog
        open
        onClose={onClose}
        projectId={7}
        viewer={viewer}
        model="claude-haiku-5-5"
        language="fr"
        onStarted={onStarted}
      />,
    );
    return { onStarted, onClose };
  };

  it('estimates, lets the user pick a range, then starts the job', async () => {
    const { onStarted, onClose } = renderDialog();
    fireEvent.change(screen.getByLabelText('assistantJob.instructions'), {
      target: { value: 'Tag dates' },
    });
    fireEvent.click(screen.getByText('assistantJob.estimateButton'));
    await screen.findByTestId('job-estimate');
    expect(api.estimateJob).toHaveBeenCalledWith({
      projectId: 7,
      manifestId: MANIFEST,
      instructions: 'Tag dates',
      language: 'fr',
      model: 'claude-haiku-5-5',
    });
    // Only f. 2 and f. 3: 2 canvases, $1.00.
    choose('assistantJob.from', 'f. 2');
    expect(
      screen.getByRole('button', { name: /assistantJob.start/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /assistantJob.start/ }));
    await waitFor(() =>
      expect(onStarted).toHaveBeenCalledWith('job-1', 'Codex Xolotl', 1),
    );
    expect(vi.mocked(api.startJob).mock.calls[0][0]).toMatchObject({
      canvasIds: [
        'https://example.org/canvas/2',
        'https://example.org/canvas/3',
      ],
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('sends no canvas list for the whole manifest', async () => {
    renderDialog();
    fireEvent.change(screen.getByLabelText('assistantJob.instructions'), {
      target: { value: 'x' },
    });
    fireEvent.click(screen.getByText('assistantJob.estimateButton'));
    await screen.findByTestId('job-estimate');
    fireEvent.click(screen.getByRole('button', { name: /assistantJob.start/ }));
    await waitFor(() => expect(api.startJob).toHaveBeenCalled());
    expect(vi.mocked(api.startJob).mock.calls[0][0].canvasIds).toBeUndefined();
  });

  it('sends the name typed, the manifest label being the default', async () => {
    const { onStarted } = renderDialog();
    const name = screen.getByLabelText('assistantJob.name');
    expect(name).toHaveAttribute('placeholder', 'Codex Xolotl');
    fireEvent.change(name, { target: { value: '  Census of 1790 ' } });
    fireEvent.change(screen.getByLabelText('assistantJob.instructions'), {
      target: { value: 'Tag dates' },
    });
    fireEvent.click(screen.getByText('assistantJob.estimateButton'));
    await screen.findByTestId('job-estimate');
    fireEvent.click(screen.getByRole('button', { name: /assistantJob.start/ }));
    await waitFor(() =>
      expect(onStarted).toHaveBeenCalledWith('job-1', 'Census of 1790', 1.5),
    );
    expect(vi.mocked(api.startJob).mock.calls[0][0]).toMatchObject({
      title: 'Census of 1790',
    });
  });

  it("shows the assistant's message when it refuses", async () => {
    vi.mocked(api.estimateJob).mockRejectedValue(
      new api.AssistantRequestError('No canvas to annotate in this manifest.'),
    );
    renderDialog();
    fireEvent.change(screen.getByLabelText('assistantJob.instructions'), {
      target: { value: 'x' },
    });
    fireEvent.click(screen.getByText('assistantJob.estimateButton'));
    expect(
      await screen.findByText('No canvas to annotate in this manifest.'),
    ).toBeInTheDocument();
  });
});

describe('panel and background runs', () => {
  beforeEach(() => vi.clearAllMocks());

  const renderPanel = () =>
    render(
      <AssistantPanel
        projectId={7}
        viewer={viewer}
        language="en"
        onClose={() => undefined}
      />,
    );

  it('follows a running job found on open, until it ends', async () => {
    vi.mocked(api.listRuns).mockResolvedValue([
      {
        runId: 'job-1',
        kind: 'job',
        title: 'Codex Xolotl',
        startedAt: '',
        finished: false,
        stopReason: null,
        events: 3,
        progress: null,
      },
    ]);
    let emit: (e: api.AssistantEvent) => void = () => undefined;
    let end: () => void = () => undefined;
    vi.mocked(api.followRun).mockImplementation(
      (_id, _from, onEvent) =>
        new Promise<void>((resolve) => {
          emit = onEvent;
          end = resolve;
        }),
    );
    renderPanel();
    const job = await screen.findByTestId('assistant-job');
    expect(job).toHaveTextContent('Codex Xolotl');
    expect(api.followRun).toHaveBeenCalledWith(
      'job-1',
      0,
      expect.any(Function),
      expect.anything(),
    );

    emit({ type: 'progress', done: 1, total: 3, label: 'f. 2' });
    await waitFor(() => expect(job).toHaveTextContent('assistantJob.progress'));
    fireEvent.click(within(job).getByText('assistant.stop'));
    expect(api.stopRun).toHaveBeenCalledWith('job-1');

    emit({ type: 'done', stopReason: 'cancelled' });
    end();
    await waitFor(() =>
      expect(job).toHaveTextContent('assistantJob.stoppedShort'),
    );
    expect(toast).toHaveBeenCalledWith('assistantJob.stopped');
    fireEvent.click(within(job).getByLabelText('assistantJob.dismiss'));
    expect(screen.queryByTestId('assistant-job')).toBeNull();
  });

  it('shows the cost, and ends with a toast opening the drafts', async () => {
    vi.mocked(api.listRuns).mockResolvedValue([
      {
        runId: 'job-1',
        kind: 'job',
        title: 'Codex Xolotl',
        startedAt: '',
        finished: false,
        stopReason: null,
        events: 0,
        progress: null,
      },
    ]);
    let emit: (e: api.AssistantEvent) => void = () => undefined;
    vi.mocked(api.followRun).mockImplementation(
      (_id, _from, onEvent) =>
        new Promise<void>(() => {
          emit = onEvent;
        }),
    );
    renderPanel();
    const job = await screen.findByTestId('assistant-job');
    expect(within(job).queryByTestId('assistant-job-cost')).toBeNull();

    emit({
      type: 'draft',
      annotationId: 'a',
      annotationPageId: 'p',
      canvasId: 'https://example.org/canvas/9',
      batchId: 12,
      annotation: {},
      cropUrl: null,
    });
    emit({
      type: 'usage',
      inputTokens: 10,
      outputTokens: 5,
      cacheReadTokens: 0,
      costUsd: 0.3071,
    });
    await waitFor(() =>
      expect(within(job).getByTestId('assistant-job-cost')).toHaveTextContent(
        'assistantJob.cost',
      ),
    );

    emit({ type: 'done', stopReason: 'end_turn' });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [content, options] = vi.mocked(toast.success).mock.calls[0];
    expect(options).toMatchObject({ duration: expect.any(Number) });
    expect(typeof content).toBe('function');
    const renderToast = content as (t: { id: string }) => ReactElement;
    render(renderToast({ id: 't1' }));
    const shown = screen.getByTestId('assistant-job-done-toast');
    expect(shown).toHaveTextContent('assistantJob.withCost');
    expect(screen.queryByTestId('review-dialog')).toBeNull();
    fireEvent.click(within(shown).getByText('assistantJob.reviewThem'));
    expect(toast.dismiss).toHaveBeenCalledWith('t1');
    expect(screen.getByTestId('review-dialog')).toHaveAttribute(
      'data-batch',
      '12',
    );
  });

  it('the toast\'s "Review them" opens the batch\'s queue in the address', async () => {
    vi.mocked(api.listRuns).mockResolvedValue([
      {
        runId: 'job-1',
        kind: 'job',
        title: 'Codex Xolotl',
        startedAt: '',
        finished: false,
        stopReason: null,
        events: 0,
        progress: null,
      },
    ]);
    let emit: (e: api.AssistantEvent) => void = () => undefined;
    vi.mocked(api.followRun).mockImplementation(
      (_id, _from, onEvent) =>
        new Promise<void>(() => {
          emit = onEvent;
        }),
    );
    // The panel as the app mounts it: its queue in the address.
    const Routed = () => {
      const [review, setReview] = useProjectReviewRoute(7);
      const location = useLocation();
      return (
        <>
          <div data-testid="location">
            {location.pathname + location.search}
          </div>
          <AssistantPanel
            projectId={7}
            viewer={viewer}
            language="en"
            onClose={() => undefined}
            review={review}
            onReviewChange={setReview}
          />
        </>
      );
    };
    render(
      <MemoryRouter initialEntries={['/app/projects/7?canvas=c2']}>
        <Routed />
      </MemoryRouter>,
    );
    await screen.findByTestId('assistant-job');
    emit({
      type: 'draft',
      annotationId: 'a',
      annotationPageId: 'p',
      canvasId: 'https://example.org/canvas/9',
      batchId: 12,
      annotation: {},
      cropUrl: null,
    });
    emit({ type: 'done', stopReason: 'end_turn' });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [content] = vi.mocked(toast.success).mock.calls[0];
    const renderToast = content as (t: { id: string }) => ReactElement;
    render(renderToast({ id: 't1' }));
    expect(screen.queryByTestId('review-dialog')).toBeNull();
    fireEvent.click(screen.getByText('assistantJob.reviewThem'));

    const url = new URL(
      screen.getByTestId('location').textContent ?? '',
      'http://mmu',
    );
    expect(url.pathname).toBe('/app/projects/7');
    expect(url.searchParams.get('review')).toBe('1');
    expect(url.searchParams.get('batch')).toBe('12');
    // The other values of the address are kept.
    expect(url.searchParams.get('canvas')).toBe('c2');
    expect(await screen.findByTestId('review-dialog')).toHaveAttribute(
      'data-batch',
      '12',
    );
  });

  it('takes over an answer still running', async () => {
    vi.mocked(api.listRuns).mockResolvedValue([
      {
        runId: 'chat-1',
        kind: 'chat',
        title: '',
        startedAt: '',
        finished: false,
        stopReason: null,
        events: 2,
        progress: null,
      },
    ]);
    vi.mocked(api.followRun).mockImplementation(async (_id, _from, onEvent) => {
      onEvent({ type: 'run', runId: 'chat-1', conversationId: 1, model: 'm' });
      onEvent({ type: 'text', delta: 'Done while you were away.' });
      onEvent({ type: 'done', stopReason: 'end_turn' });
    });
    renderPanel();
    expect(
      await screen.findByText('Done while you were away.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/assistant.resumed/)).toBeInTheDocument();
    expect(api.followRun).toHaveBeenCalledWith(
      'chat-1',
      0,
      expect.any(Function),
      expect.anything(),
    );
  });

  it('renames a job from its card, and keeps the name as it runs', async () => {
    vi.mocked(api.listRuns).mockResolvedValue([
      {
        runId: 'job-1',
        kind: 'job',
        title: 'Codex Xolotl',
        startedAt: '',
        finished: false,
        stopReason: null,
        events: 0,
        progress: null,
      },
    ]);
    let emit: (e: api.AssistantEvent) => void = () => undefined;
    vi.mocked(api.followRun).mockImplementation(
      (_id, _from, onEvent) =>
        new Promise<void>(() => {
          emit = onEvent;
        }),
    );
    vi.mocked(api.renameRun).mockResolvedValue({
      runId: 'job-1',
      title: 'Census',
    });
    renderPanel();
    const job = await screen.findByTestId('assistant-job');

    // Esc cancels.
    fireEvent.click(within(job).getByLabelText('batch.rename'));
    const field = within(job).getByLabelText('batch.renameLabel');
    expect(field).toHaveValue('Codex Xolotl');
    fireEvent.change(field, { target: { value: 'Other' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(job).toHaveTextContent('Codex Xolotl');
    expect(api.renameRun).not.toHaveBeenCalled();

    // Enter saves.
    fireEvent.click(within(job).getByLabelText('batch.rename'));
    const again = within(job).getByLabelText('batch.renameLabel');
    fireEvent.change(again, { target: { value: ' Census ' } });
    fireEvent.keyDown(again, { key: 'Enter' });
    await waitFor(() => expect(job).toHaveTextContent('Census'));
    expect(api.renameRun).toHaveBeenCalledWith('job-1', 'Census');
    expect(within(job).queryByLabelText('batch.renameLabel')).toBeNull();

    // Progress events don't bring the old name back.
    emit({ type: 'progress', done: 1, total: 3, label: 'f. 2' });
    await waitFor(() => expect(job).toHaveTextContent('assistantJob.progress'));
    expect(job).toHaveTextContent('Census');
    expect(job).not.toHaveTextContent('Codex Xolotl');
  });

  it('keeps the field open when the rename fails', async () => {
    vi.mocked(api.listRuns).mockResolvedValue([
      {
        runId: 'job-1',
        kind: 'job',
        title: 'Codex Xolotl',
        startedAt: '',
        finished: false,
        stopReason: null,
        events: 0,
        progress: null,
      },
    ]);
    vi.mocked(api.followRun).mockImplementation(() => new Promise(() => {}));
    vi.mocked(api.renameRun).mockRejectedValue(new Error('404'));
    renderPanel();
    const job = await screen.findByTestId('assistant-job');
    fireEvent.click(within(job).getByLabelText('batch.rename'));
    const field = within(job).getByLabelText('batch.renameLabel');
    fireEvent.change(field, { target: { value: 'Census' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    // The toast renders what failed and the next step (see toastError).
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(within(job).getByLabelText('batch.renameLabel')).toHaveValue(
      'Census',
    );
  });
});
