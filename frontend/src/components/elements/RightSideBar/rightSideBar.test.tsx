import { beforeEach, describe, expect, it } from 'vitest';
import { useEffect } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { RightSideBar, type SideBarPanel } from './RightSideBar.tsx';
import { LAYOUT_KEY, resetSideBar, showSidePanel } from './sideBarStore.ts';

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
function Content({ id }: { id: string }) {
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
const bar = () => (
  <RightSideBar panels={[panel('assistant'), panel('media')]} />
);
const stored = () => JSON.parse(window.localStorage.getItem(LAYOUT_KEY)!);
const frame = (id: string) => screen.getByTestId(`side-panel-${id}`);

/** Both panels shown: assistant on top, media below. */
function openBoth() {
  render(bar());
  fireEvent.click(screen.getByRole('button', { name: 'Show assistant' }));
  fireEvent.click(screen.getByRole('button', { name: 'Show media' }));
}

describe('RightSideBar', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
    });
    window.localStorage.clear();
    resetSideBar();
    mounts = {};
  });

  it('starts closed: the strip only, panels mounted when first shown', () => {
    render(bar());
    expect(screen.getByTestId('side-bar-strip')).toBeInTheDocument();
    expect(screen.queryByTestId('content-assistant')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show media' }));
    expect(screen.getByTestId('content-media')).toBeVisible();
    expect(frame('media')).toHaveAttribute('data-slot', '0');
    expect(screen.queryByTestId('content-assistant')).toBeNull();
  });

  it('stacks two panels with a divider, and remembers the layout', () => {
    openBoth();
    expect(frame('assistant')).toHaveAttribute('data-slot', '0');
    expect(frame('media')).toHaveAttribute('data-slot', '1');
    expect(screen.getByTestId('side-bar-divider')).toHaveAttribute(
      'aria-orientation',
      'horizontal',
    );
    expect(stored()).toMatchObject({
      open: true,
      slots: ['assistant', 'media'],
    });
  });

  it('restores the remembered layout', () => {
    window.localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({
        open: true,
        slots: ['media', 'assistant'],
        folded: ['assistant'],
        sideBySide: true,
      }),
    );
    render(bar());
    expect(frame('media')).toHaveAttribute('data-slot', '0');
    expect(frame('assistant')).toHaveAttribute('data-folded', 'true');
    expect(screen.getByTestId('side-bar-slots')).toHaveStyle({
      flexDirection: 'row',
    });
  });

  it('opens the media panel where the former Library was', () => {
    window.localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({
        open: true,
        slots: ['assistant', 'library'],
        folded: ['library'],
      }),
    );
    render(
      <RightSideBar
        panels={[panel('assistant'), panel('media'), panel('manifests')]}
      />,
    );
    expect(frame('media')).toHaveAttribute('data-slot', '1');
    expect(frame('media')).toHaveAttribute('data-folded', 'true');
    expect(screen.queryByTestId('side-panel-manifests')).toBeNull();
  });

  it('folds a panel to its header and unfolds it', () => {
    openBoth();
    const header = screen.getByTestId('side-panel-header-media');
    fireEvent.click(
      within(header).getByRole('button', { name: 'sideBar.fold' }),
    );
    expect(screen.getByTestId('content-media')).not.toBeVisible();
    expect(header).toBeVisible();
    // No divider while one panel is folded.
    expect(screen.queryByTestId('side-bar-divider')).toBeNull();
    expect(stored().folded).toEqual(['media']);
    fireEvent.click(
      within(header).getByRole('button', { name: 'sideBar.unfold' }),
    );
    expect(screen.getByTestId('content-media')).toBeVisible();
  });

  it('moves a panel to the other slot with its header button, without remounting it', () => {
    openBoth();
    fireEvent.click(
      within(screen.getByTestId('side-panel-header-assistant')).getByRole(
        'button',
        { name: 'sideBar.moveDown' },
      ),
    );
    expect(frame('assistant')).toHaveAttribute('data-slot', '1');
    expect(frame('media')).toHaveAttribute('data-slot', '0');
    expect(mounts.assistant).toBe(1);
  });

  it('swaps panels by dragging a header onto the other panel', () => {
    openBoth();
    fireEvent.dragStart(screen.getByTestId('side-panel-header-media'));
    fireEvent.dragOver(frame('assistant'));
    fireEvent.drop(frame('assistant'));
    expect(frame('media')).toHaveAttribute('data-slot', '0');
    expect(frame('assistant')).toHaveAttribute('data-slot', '1');
  });

  it('stacks three panels, each with its dividers and move buttons', () => {
    render(
      <RightSideBar
        panels={[panel('assistant'), panel('media'), panel('manifests')]}
      />,
    );
    for (const id of ['assistant', 'media', 'manifests'])
      fireEvent.click(screen.getByRole('button', { name: `Show ${id}` }));
    for (const id of ['assistant', 'media', 'manifests'])
      expect(screen.getByTestId(`content-${id}`)).toBeVisible();
    expect(screen.getAllByTestId('side-bar-divider')).toHaveLength(2);

    // The second divider moves between media and manifests only.
    const [first, second] = screen.getAllByTestId('side-bar-divider');
    fireEvent.keyDown(second, { key: 'ArrowDown' });
    expect(second).toHaveAttribute('aria-valuenow', '55');
    expect(first).not.toHaveAttribute('aria-valuenow', '55');
    expect(stored().sizes.assistant).toBeUndefined();

    // Up only for the last one, down only for the first one.
    const buttons = (id: string) =>
      within(screen.getByTestId(`side-panel-header-${id}`));
    expect(
      buttons('assistant').queryByRole('button', { name: 'sideBar.moveUp' }),
    ).toBeNull();
    expect(
      buttons('manifests').queryByRole('button', { name: 'sideBar.moveDown' }),
    ).toBeNull();
    fireEvent.click(
      buttons('manifests').getByRole('button', { name: 'sideBar.moveUp' }),
    );
    expect(stored().slots).toEqual(['assistant', 'manifests', 'media']);

    // The middle one folded: one divider, between the other two.
    fireEvent.click(
      buttons('manifests').getByRole('button', { name: 'sideBar.fold' }),
    );
    expect(screen.getAllByTestId('side-bar-divider')).toHaveLength(1);
    expect(mounts).toEqual({ assistant: 1, media: 1, manifests: 1 });
  });

  it('puts the panels side by side and back', () => {
    openBoth();
    fireEvent.click(screen.getByRole('button', { name: 'sideBar.sideBySide' }));
    expect(screen.getByTestId('side-bar-slots')).toHaveStyle({
      flexDirection: 'row',
    });
    expect(screen.getByTestId('side-bar-divider')).toHaveAttribute(
      'aria-orientation',
      'vertical',
    );
    expect(stored().sideBySide).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'sideBar.stacked' }));
    expect(stored().sideBySide).toBe(false);
  });

  it('moves the divider with the keyboard', () => {
    openBoth();
    const divider = screen.getByTestId('side-bar-divider');
    expect(divider).toHaveAttribute('aria-valuenow', '50');
    fireEvent.keyDown(divider, { key: 'ArrowDown' });
    expect(divider).toHaveAttribute('aria-valuenow', '55');
    fireEvent.keyDown(divider, { key: 'ArrowUp' });
    fireEvent.keyDown(divider, { key: 'ArrowUp' });
    expect(divider).toHaveAttribute('aria-valuenow', '45');
    fireEvent.keyDown(divider, { key: 'End' });
    expect(divider).toHaveAttribute('aria-valuenow', '85');
    expect(stored().sizes.assistant).toBeCloseTo(1.7);
  });

  it('resizes the bar from its edge with the keyboard', () => {
    openBoth();
    const edge = screen.getByTestId('side-bar-edge');
    expect(edge).toHaveAttribute('aria-valuenow', '380');
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(edge).toHaveAttribute('aria-valuenow', '396');
    expect(stored().width).toBe(396);
  });

  it('hides a panel from its header; the bar closes with the last one, and panels stay mounted', () => {
    openBoth();
    fireEvent.click(
      within(screen.getByTestId('side-panel-header-assistant')).getByRole(
        'button',
        { name: 'Hide assistant' },
      ),
    );
    expect(frame('media')).toHaveAttribute('data-slot', '0');
    expect(screen.getByTestId('content-assistant')).not.toBeVisible();
    fireEvent.click(
      within(screen.getByTestId('side-bar-strip')).getByRole('button', {
        name: 'Hide media',
      }),
    );
    expect(screen.getByTestId('side-bar-slots')).not.toBeVisible();
    act(() => showSidePanel('assistant'));
    expect(screen.getByTestId('content-assistant')).toBeVisible();
    expect(mounts.assistant).toBe(1);
  });
});
