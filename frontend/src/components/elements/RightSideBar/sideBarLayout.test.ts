import { describe, expect, it } from 'vitest';
import {
  barWidth,
  DEFAULT_LAYOUT,
  hidePanel,
  isShown,
  MAX_SPLIT,
  MIN_WIDTH,
  movePanel,
  normalizeLayout,
  setBarWidth,
  setSplit,
  showPanel,
  swapSlots,
  toggleFold,
  togglePanel,
  toggleSideBySide,
} from './sideBarLayout.ts';

const PANELS = ['assistant', 'library'];
const both = showPanel(showPanel(DEFAULT_LAYOUT, 'assistant'), 'library');

describe('side bar layout', () => {
  it('shows a panel in the first empty slot, then the second', () => {
    const one = showPanel(DEFAULT_LAYOUT, 'assistant');
    expect(one).toMatchObject({ open: true, slots: ['assistant', null] });
    expect(both.slots).toEqual(['assistant', 'library']);
    // A third panel replaces the second slot's.
    expect(showPanel(both, 'notes').slots).toEqual(['assistant', 'notes']);
  });

  it('hides a panel; the other moves up; the bar closes when empty', () => {
    const left = hidePanel(both, 'assistant');
    expect(left).toMatchObject({ open: true, slots: ['library', null] });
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

  it('moves a panel to the other slot, swapping with the one there', () => {
    expect(movePanel(both, 'library', 0).slots).toEqual([
      'library',
      'assistant',
    ]);
    const one = showPanel(DEFAULT_LAYOUT, 'assistant');
    expect(movePanel(one, 'assistant', 1).slots).toEqual([null, 'assistant']);
    expect(swapSlots(both).slots).toEqual(['library', 'assistant']);
  });

  it('keeps the split and the widths in range, one width per arrangement', () => {
    expect(setSplit(both, 2).split).toBe(MAX_SPLIT);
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
          width: 99999,
        },
        PANELS,
      ),
    ).toMatchObject({
      open: true,
      slots: ['assistant', null],
      folded: ['assistant'],
      split: 0.5,
      width: 1200,
    });
    // A build without the assistant: its slot is empty, the bar closed.
    expect(
      normalizeLayout({ open: true, slots: ['assistant', null] }, ['library']),
    ).toMatchObject({ open: false, slots: [null, null] });
    expect(normalizeLayout('garbage', PANELS)).toEqual(DEFAULT_LAYOUT);
  });
});
