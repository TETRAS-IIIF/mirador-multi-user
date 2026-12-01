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

import { AssistantDock } from './components/AssistantDock.tsx';

const dock = (projectId?: number) => (
  <AssistantDock projectId={projectId} viewer={null} language="en" />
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
    document.documentElement.style.removeProperty('--mmu-dock-width');
    mounts.mockClear();
    countAnnotations.mockClear();
  });

  it('starts collapsed: a strip with the open button, no panel', () => {
    render(dock());
    expect(screen.getByTestId('assistant-strip')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'assistant.open' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('assistant-panel')).toBeNull();
    expect(
      document.documentElement.style.getPropertyValue('--mmu-dock-width'),
    ).toBe('52px');
  });

  it('outside a project, opens on a short note and collapses back', () => {
    render(dock());
    fireEvent.click(screen.getByRole('button', { name: 'assistant.open' }));
    expect(screen.getByTestId('assistant-dock-no-project')).toHaveTextContent(
      'assistant.dockNoProject',
    );
    expect(screen.queryByTestId('assistant-strip')).toBeNull();
    expect(
      document.documentElement.style.getPropertyValue('--mmu-dock-width'),
    ).toBe('380px');
    expect(window.localStorage.getItem('mmu.assistant.dockOpen')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'assistant.collapse' }));
    expect(screen.getByTestId('assistant-strip')).toBeInTheDocument();
    expect(window.localStorage.getItem('mmu.assistant.dockOpen')).toBe('false');
  });

  it('Ctrl + / toggles the dock', () => {
    render(dock());
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: '/', ctrlKey: true }),
      );
    });
    expect(screen.getByTestId('assistant-dock-no-project')).toBeInTheDocument();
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

  it('another project gets its own panel', () => {
    window.localStorage.setItem('mmu.assistant.dockOpen', 'true');
    const { rerender } = render(dock(5));
    expect(screen.getByTestId('assistant-panel')).toHaveTextContent('panel 5');
    rerender(dock(6));
    expect(screen.getByTestId('assistant-panel')).toHaveTextContent('panel 6');
    expect(mounts).toHaveBeenLastCalledWith(6);
  });
});
