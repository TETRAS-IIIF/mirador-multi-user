import { describe, expect, it } from 'vitest';
import {
  barWidth,
  DEFAULT_LAYOUT,
  growOf,
  hidePanel,
  isShown,
  MAX_SPLIT,
  MIN_WIDTH,
  movePanel,
  normalizeLayout,
  setBarWidth,
  setSplit,
  showPanel,
  splitOf,
  toggleFold,
  togglePanel,
  toggleSideBySide,
} from './sideBarLayout.ts';

const PANELS = ['assistant', 'library'];
const both = showPanel(showPanel(DEFAULT_LAYOUT, 'assistant'), 'library');
const three = showPanel(both, 'notes');

describe('side bar layout', () => {
  it('shows as many panels as asked, each after the others', () => {
    const one = showPanel(DEFAULT_LAYOUT, 'assistant');
    expect(one).toMatchObject({ open: true, slots: ['assistant'] });
    expect(both.slots).toEqual(['assistant', 'library']);
    expect(three.slots).toEqual(['assistant', 'library', 'notes']);
    // Already there: it stays where it is.
    expect(showPanel(three, 'library').slots).toEqual(three.slots);
  });

  it('hides a panel; the other moves up; the bar closes when empty', () => {
    const left = hidePanel(both, 'assistant');
    expect(left).toMatchObject({ open: true, slots: ['library'] });
    expect(hidePanel(left, 'library')).toMatchObject({ open: false });
    expect(togglePanel(left, 'library').open).toBe(false);
    expect(isShown(togglePanel(left, 'assistant'), 'assistant')).toBe(true);
  });

  it('folds and unfolds; showing a folded panel unfolds it', () => {
    const folded = toggleFold(both, 'library');
    expect(folded.folded).toEqual(['library']);
    expect(toggleFold(folded, 'library').folded).toEqual([]);
    expect(showPanel(folded, 'library').folded).toEqual([]);
    // Not in a slot: nothing to fold.
    expect(toggleFold(DEFAULT_LAYOUT, 'library')).toBe(DEFAULT_LAYOUT);
  });

  it('moves a panel to a position; the others make room', () => {
    expect(movePanel(both, 'library', 0).slots).toEqual([
      'library',
      'assistant',
    ]);
    expect(movePanel(three, 'notes', 0).slots).toEqual([
      'notes',
      'assistant',
      'library',
    ]);
    expect(movePanel(three, 'assistant', 1).slots).toEqual([
      'library',
      'assistant',
      'notes',
    ]);
    expect(movePanel(three, 'library', 1)).toBe(three);
  });

  it('moves the limit between two panels, the third keeps its size', () => {
    const moved = setSplit(three, 'assistant', 'library', 0.75);
    expect(splitOf(moved, 'assistant', 'library')).toBeCloseTo(0.75);
    expect(growOf(moved, 'assistant')).toBeCloseTo(1.5);
    expect(growOf(moved, 'library')).toBeCloseTo(0.5);
    expect(growOf(moved, 'notes')).toBeCloseTo(1);
    // A small panel left alone unfolded still fills the bar.
    const alone = toggleFold(toggleFold(moved, 'assistant'), 'notes');
    expect(growOf(alone, 'library')).toBeCloseTo(1);
  });

  it('keeps the split and the widths in range, one width per arrangement', () => {
    expect(
      splitOf(
        setSplit(both, 'assistant', 'library', 2),
        'assistant',
        'library',
      ),
    ).toBeCloseTo(MAX_SPLIT);
    expect(setBarWidth(both, 10).width).toBe(MIN_WIDTH);
    const side = setBarWidth(toggleSideBySide(both), 900);
    expect(side).toMatchObject({ sideBySide: true, sideWidth: 900 });
    expect(barWidth(side)).toBe(900);
    expect(barWidth(toggleSideBySide(side))).toBe(both.width);
  });

  it('reads back only valid layouts with available panels', () => {
    expect(
      normalizeLayout(
        {
          open: true,
          slots: ['assistant', 'assistant'],
          folded: ['assistant', 'gone', 3],
          split: 'x',
          sizes: { assistant: 'x', library: 2, gone: 1 },
          width: 99999,
        },
        PANELS,
      ),
    ).toMatchObject({
      open: true,
      slots: ['assistant'],
      folded: ['assistant'],
      sizes: { library: 2 },
      width: 1200,
    });
    // A build without the assistant: its slot is empty, the bar closed.
    expect(
      normalizeLayout({ open: true, slots: ['assistant', null] }, ['library']),
    ).toMatchObject({ open: false, slots: [] });
    expect(normalizeLayout('garbage', PANELS)).toEqual(DEFAULT_LAYOUT);
  });

  it('reads a layout stored by the former two-slot bar', () => {
    const old = normalizeLayout(
      { open: true, slots: ['library', 'assistant'], split: 0.7 },
      PANELS,
    );
    expect(old.slots).toEqual(['library', 'assistant']);
    expect(splitOf(old, 'library', 'assistant')).toBeCloseTo(0.7);
    expect(
      normalizeLayout({ open: true, slots: [null, 'library'] }, PANELS),
    ).toMatchObject({ open: true, slots: ['library'] });
  });
});
