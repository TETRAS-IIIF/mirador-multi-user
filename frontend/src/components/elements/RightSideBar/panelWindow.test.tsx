import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { RightSideBar, type SideBarPanel } from './RightSideBar.tsx';
import {
  getSideBarLayout,
  resetSideBar,
  showSidePanel,
} from './sideBarStore.ts';
import { usePanelWindow } from './panelWindow.ts';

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

let mounts: Record<string, number> = {};
/** The window the panel's content last saw. */
const seen: { window: Window | null } = { window: null };
function Content({ id }: { id: string }) {
  const panelWindow = usePanelWindow();
  useEffect(() => {
    seen.window = panelWindow;
  });
  useEffect(() => {
    mounts[id] = (mounts[id] ?? 0) + 1;
  }, [id]);
  return <div data-testid={`content-${id}`}>{id} content</div>;
}
const panel = (id: string): SideBarPanel => ({
  id,
  title: id,
  icon: <span>{id[0]}</span>,
  showLabel: `Show ${id}`,
  hideLabel: `Hide ${id}`,
  content: <Content id={id} />,
});

/** A browser window as window.open returns it, with a real document. */
function fakeWindow() {
  const doc = document.implementation.createHTMLDocument('');
  const listeners: Record<string, (() => void)[]> = {};
  const win = {
    document: doc,
    closed: false,
    navigator: window.navigator,
    focus: vi.fn(),
    close: vi.fn(() => {
      if (win.closed) return;
      win.closed = true;
      listeners.pagehide?.forEach((listener) => listener());
    }),
    addEventListener: (type: string, listener: () => void) => {
      (listeners[type] ??= []).push(listener);
    },
    removeEventListener: () => undefined,
  };
  return win;
}

const renderBar = () =>
  render(<RightSideBar panels={[panel('assistant'), panel('media')]} />);

function popOutMedia() {
  const win = fakeWindow();
  const open = vi
    .spyOn(window, 'open')
    .mockReturnValue(win as unknown as Window);
  const { unmount } = renderBar();
  fireEvent.click(screen.getByRole('button', { name: 'Show media' }));
  fireEvent.click(screen.getByRole('button', { name: 'sideBar.popOut' }));
  return { win, open, unmount, popup: within(win.document.body) };
}

describe('Side-bar panel in a window of its own', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
    });
    window.localStorage.clear();
    resetSideBar();
    mounts = {};
    seen.window = null;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('moves the panel to the window, without remounting it', () => {
    const { win, open, popup } = popOutMedia();
    expect(open).toHaveBeenCalledWith(
      '',
      'mmu-panel-media',
      expect.stringContaining('popup'),
    );
    expect(win.document.body.contains(popup.getByTestId('content-media'))).toBe(
      true,
    );
    expect(screen.queryByTestId('content-media')).toBeNull();
    expect(getSideBarLayout().slots).not.toContain('media');
    expect(seen.window).toBe(win);
    expect(win.document.title).toBe('media');
    expect(mounts.media).toBe(1);
  });

  it('brings the window forward from the strip, or when the panel is asked for', () => {
    const { win } = popOutMedia();
    fireEvent.click(
      screen.getByRole('button', { name: 'sideBar.focusWindow' }),
    );
    expect(win.focus).toHaveBeenCalledTimes(1);
    act(() => showSidePanel('media'));
    expect(win.focus).toHaveBeenCalledTimes(2);
    expect(getSideBarLayout().slots).not.toContain('media');
  });

  it('comes back to the bar from its window, still mounted', () => {
    const { win } = popOutMedia();
    // That document has no window here, which role queries need.
    const dockButton = win.document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="sideBar.dock"]',
    );
    act(() => dockButton!.click());
    expect(win.close).toHaveBeenCalled();
    expect(screen.getByTestId('content-media')).toBeVisible();
    expect(screen.getByTestId('side-panel-media')).toHaveAttribute(
      'data-slot',
      '0',
    );
    expect(seen.window).toBe(window);
    expect(mounts.media).toBe(1);
  });

  it('comes back to the bar when the user closes the window', () => {
    const { win } = popOutMedia();
    act(() => win.close());
    expect(screen.getByTestId('content-media')).toBeVisible();
    expect(
      within(screen.getByTestId('side-bar-strip')).getByRole('button', {
        name: 'Hide media',
      }),
    ).toBeInTheDocument();
    expect(mounts.media).toBe(1);
  });

  it('stays in the bar when the browser blocks the window', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Show media' }));
    fireEvent.click(screen.getByRole('button', { name: 'sideBar.popOut' }));
    expect(screen.getByTestId('content-media')).toBeVisible();
    expect(getSideBarLayout().slots).toContain('media');
  });

  it('offers the window to every panel', () => {
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Show assistant' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show media' }));
    expect(
      screen.getAllByRole('button', { name: 'sideBar.popOut' }),
    ).toHaveLength(2);
  });

  it('closes the windows when the bar goes away', () => {
    const { win, unmount } = popOutMedia();
    unmount();
    expect(win.close).toHaveBeenCalled();
  });
});
