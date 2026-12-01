import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useEffect } from 'react';
import type { AssistantStatus } from './components/AssistantPanel.tsx';
import type { AssistantEvent, AssistantPage } from './api.ts';

// The job's events: what the dock follows under the open button.
let jobEvents: AssistantEvent[] = [];
const followRun = vi.fn(
  async (
    _runId: string,
    _from: number,
    onEvent: (event: AssistantEvent) => void,
  ) => {
    jobEvents.forEach(onEvent);
    // Still running: the stream stays open.
    if (!jobEvents.some((e) => e.type === 'done'))
      await new Promise(() => undefined);
  },
);
vi.mock('./api.ts', async () => ({
  ...(await vi.importActual<object>('./api.ts')),
  followRun: (...args: Parameters<typeof followRun>) => followRun(...args),
}));
const runPageAction = vi.fn(async () => 'ok');
vi.mock('./uiBridge.ts', () => ({
  runPageAction: (...args: unknown[]) => runPageAction(...(args as [])),
}));

const countAnnotations = vi.fn(async () => ({ count: 3 }));
vi.mock('../mirador/api/annotationApi.ts', () => ({
  countAnnotations: (...args: unknown[]) => countAnnotations(...(args as [])),
}));

// The real panel needs Mirador and the assistant backend: a fake that
// reports a running job, and counts how many times it was mounted.
const mounts = vi.fn();
vi.mock('./components/AssistantPanel.tsx', () => ({
  AssistantPanel: ({
    projectId,
    onClose,
    onStatusChange,
  }: {
    projectId: number;
    onClose: () => void;
    onStatusChange?: (status: AssistantStatus) => void;
  }) => {
    useEffect(() => {
      mounts(projectId);
      onStatusChange?.({
        draftCount: 7,
        jobs: [
          {
            runId: 'r1',
            title: 'Describe plates',
            done: 4,
            total: 9,
            drafts: 12,
            finished: false,
            stopReason: null,
          },
        ],
      });
    }, [projectId, onStatusChange]);
    return (
      <div data-testid="assistant-panel">
        panel {projectId}
        <button onClick={onClose}>Collapse the assistant</button>
      </div>
    );
  },
}));

// The general panel (outside projects) needs the assistant backend: a fake.
const generalMounts = vi.fn();
vi.mock('./components/AssistantGeneralPanel.tsx', () => ({
  AssistantGeneralPanel: ({
    page,
    onClose,
    job,
    onOpenJobProject,
  }: {
    page: string;
    onClose: () => void;
    job?: { title: string } | null;
    onOpenJobProject?: () => void;
  }) => {
    useEffect(() => {
      generalMounts();
    }, []);
    return (
      <div data-testid="assistant-general-panel">
        general on {page}
        <button onClick={onClose}>Collapse the general assistant</button>
        {job && <span data-testid="general-job">{job.title}</span>}
        <button onClick={onOpenJobProject}>open job project</button>
      </div>
    );
  },
}));

import { AssistantDock } from './components/AssistantDock.tsx';

const dock = (projectId?: number, page: AssistantPage = 'projects') => (
  <AssistantDock
    projectId={projectId}
    projectTitle={projectId ? `Project ${projectId}` : undefined}
    page={page}
    viewer={null}
    language="en"
  />
);

// Some test environments (CI) have no localStorage: use an in-memory one.
const memoryStorage = (() => {
  let items: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in items ? items[key] : null),
    setItem: (key: string, value: string) => {
      items[key] = String(value);
    },
    removeItem: (key: string) => {
      delete items[key];
    },
    clear: () => {
      items = {};
    },
  };
})();

describe('AssistantDock', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
    });
    window.localStorage.clear();
    mounts.mockClear();
    generalMounts.mockClear();
    countAnnotations.mockClear();
    followRun.mockClear();
    runPageAction.mockClear();
    jobEvents = [];
  });

  it('starts collapsed: a strip with the open button, no panel', () => {
    render(dock());
    expect(screen.getByTestId('assistant-strip')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'assistant.open' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('assistant-panel')).toBeNull();
  });

  it('outside a project, opens the general conversation for the page and collapses back', () => {
    const { rerender } = render(dock(undefined, 'media'));
    fireEvent.click(screen.getByRole('button', { name: 'assistant.open' }));
    expect(screen.getByTestId('assistant-general-panel')).toHaveTextContent(
      'general on media',
    );
    expect(screen.queryByTestId('assistant-strip')).toBeNull();
    expect(window.localStorage.getItem('mmu.assistant.dockOpen')).toBe('true');

    // Another page: the same conversation, told the new page.
    rerender(dock(undefined, 'groups'));
    expect(screen.getByTestId('assistant-general-panel')).toHaveTextContent(
      'general on groups',
    );
    expect(generalMounts).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByRole('button', { name: 'Collapse the general assistant' }),
    );
    expect(screen.getByTestId('assistant-strip')).toBeInTheDocument();
    expect(window.localStorage.getItem('mmu.assistant.dockOpen')).toBe('false');
  });

  it('keeps the general conversation while the user visits a project', () => {
    window.localStorage.setItem('mmu.assistant.dockOpen', 'true');
    const { rerender } = render(dock(undefined, 'projects'));
    expect(screen.getByTestId('assistant-general-panel')).toBeVisible();
    rerender(dock(5));
    expect(screen.getByTestId('assistant-panel')).toBeVisible();
    expect(screen.getByTestId('assistant-general-panel')).not.toBeVisible();
    rerender(dock(undefined, 'projects'));
    expect(screen.getByTestId('assistant-general-panel')).toBeVisible();
    expect(generalMounts).toHaveBeenCalledTimes(1);
  });

  it('Ctrl + / toggles the dock', () => {
    render(dock());
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '/', ctrlKey: true }),
      );
    });
    expect(screen.getByTestId('assistant-general-panel')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '/', ctrlKey: true }),
      );
    });
    expect(screen.getByTestId('assistant-strip')).toBeInTheDocument();
  });

  it('remembers that it was open', () => {
    window.localStorage.setItem('mmu.assistant.dockOpen', 'true');
    render(dock(5));
    expect(screen.getByTestId('assistant-panel')).toBeVisible();
  });

  it('in a project, shows the draft count before the panel was opened', async () => {
    render(dock(5));
    expect(
      await screen.findByLabelText('assistant.reviewDrafts'),
    ).toBeVisible();
    expect(countAnnotations).toHaveBeenCalledWith({
      projectId: 5,
      status: 'draft',
    });
  });

  it('collapsing keeps the panel mounted, and the strip shows its jobs and drafts', async () => {
    jobEvents = [{ type: 'progress', done: 4, total: 9, label: '' }];
    render(dock(5));
    fireEvent.click(screen.getByRole('button', { name: 'assistant.open' }));
    expect(screen.getByTestId('assistant-panel')).toBeVisible();

    fireEvent.click(
      screen.getByRole('button', { name: 'Collapse the assistant' }),
    );
    // Hidden, not unmounted: the conversation and its jobs go on.
    expect(screen.getByTestId('assistant-panel')).not.toBeVisible();
    expect(mounts).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByTestId('assistant-strip-job')).toHaveTextContent(
        '4/9',
      ),
    );
    expect(screen.getByLabelText('assistant.reviewDrafts')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'assistant.open' }));
    expect(screen.getByTestId('assistant-panel')).toBeVisible();
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  describe('the current background job, under the open button', () => {
    const progress = (done: number): AssistantEvent => ({
      type: 'progress',
      done,
      total: 9,
      label: '',
    });
    const strippedJob = () => screen.findByTestId('assistant-strip-job');
    /** A job tracked earlier (e.g. before a reload). */
    const trackedEarlier = () =>
      window.localStorage.setItem(
        'mmu.assistant.job',
        JSON.stringify({
          runId: 'r1',
          title: 'Describe plates',
          projectId: 5,
          projectTitle: 'Project 5',
        }),
      );

    it('shows a check once done, until the user opens the assistant', async () => {
      jobEvents = [progress(9), { type: 'done', stopReason: 'end_turn' }];
      trackedEarlier();
      render(dock(5));
      expect(await strippedJob()).toHaveAttribute('data-outcome', 'finished');
      fireEvent.click(await strippedJob());
      expect(screen.getByTestId('assistant-panel')).toBeVisible();
      fireEvent.click(
        screen.getByRole('button', { name: 'Collapse the assistant' }),
      );
      // Seen: the strip no longer shows it.
      await waitFor(() =>
        expect(screen.queryByTestId('assistant-strip-job')).toBeNull(),
      );
    });

    it('shows an error badge when the job ended early', async () => {
      jobEvents = [progress(3), { type: 'done', stopReason: 'error' }];
      trackedEarlier();
      render(dock(5));
      expect(await strippedJob()).toHaveAttribute('data-outcome', 'failed');
    });

    it('follows the job on other pages and after a reload', async () => {
      jobEvents = [progress(4)];
      const { unmount } = render(dock(5));
      // The project's panel reports the job it started.
      fireEvent.click(screen.getByRole('button', { name: 'assistant.open' }));
      fireEvent.click(
        screen.getByRole('button', { name: 'Collapse the assistant' }),
      );
      expect(await strippedJob()).toHaveTextContent('4/9');
      unmount();
      // A fresh dock outside any project: the job comes from the browser.
      render(dock(undefined, 'media'));
      expect(await strippedJob()).toHaveTextContent('4/9');
      expect(followRun).toHaveBeenLastCalledWith(
        'r1',
        0,
        expect.any(Function),
        expect.anything(),
      );
    });

    it('outside its project, opens the assistant on it, with a way to the project', async () => {
      jobEvents = [progress(4)];
      trackedEarlier();
      render(dock(undefined, 'media'));
      fireEvent.click(await strippedJob());
      expect(screen.getByTestId('general-job')).toHaveTextContent(
        'Describe plates',
      );
      fireEvent.click(screen.getByRole('button', { name: 'open job project' }));
      expect(runPageAction).toHaveBeenCalledWith('navigate', {
        page: 'projects',
        project_id: 5,
      });
    });
  });

  it('another project gets its own panel', () => {
    window.localStorage.setItem('mmu.assistant.dockOpen', 'true');
    const { rerender } = render(dock(5));
    expect(screen.getByTestId('assistant-panel')).toHaveTextContent('panel 5');
    rerender(dock(6));
    expect(screen.getByTestId('assistant-panel')).toHaveTextContent('panel 6');
    expect(mounts).toHaveBeenLastCalledWith(6);
  });
});
