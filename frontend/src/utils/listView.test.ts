import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import {
  applyListState,
  DEFAULT_LIST_STATE,
  ListState,
  ListViewItem,
} from './listView.ts';

const NOW = Date.UTC(2026, 5, 30);
const daysAgo = (days: number) => dayjs(NOW - days * 86_400_000);

const item = (
  id: number,
  title: string,
  extra: Partial<ListViewItem> = {},
): ListViewItem => ({
  id,
  title,
  description: '',
  tags: [],
  shared: false,
  created_at: dayjs(Date.UTC(2026, 0, id)),
  updated_at: daysAgo(10 - id),
  ...extra,
});

const ITEMS = [
  item(1, 'Códice Mendoza', { tags: ['aztec', 'tribute'] }),
  item(2, 'codex Xolotl', { tags: ['Aztec'], shared: true }),
  item(3, 'Florentine', { description: 'Book XII of the codex' }),
  item(4, 'Map 10', { mediaTypes: 'video' }),
  item(5, 'Map 2', { mediaTypes: 'image', shared: true }),
];

const view = (change: Partial<ListState>) =>
  applyListState(ITEMS, { ...DEFAULT_LIST_STATE, size: 10, ...change }, NOW);
const ids = (items: ListViewItem[]) => items.map((i) => i.id);

describe('applyListState', () => {
  it('sorts by last update, newest first, by default', () => {
    expect(ids(view({}).pageItems)).toEqual([5, 4, 3, 2, 1]);
  });

  it('pages, and serves the last page after the list shrank', () => {
    expect(ids(view({ size: 2, page: 2 }).pageItems)).toEqual([3, 2]);
    const past = view({ size: 2, page: 9 });
    expect(past.page).toBe(3);
    expect(past.totalPages).toBe(3);
    expect(ids(past.pageItems)).toEqual([1]);
  });

  it('gives one empty page when nothing matches', () => {
    expect(view({ q: 'zzz', page: 3 })).toMatchObject({
      pageItems: [],
      total: 0,
      page: 1,
      totalPages: 1,
    });
  });

  it('searches title, description and tags, ignoring case and accents', () => {
    expect(ids(view({ q: 'CODICE' }).pageItems)).toEqual([1]);
    expect(
      ids(view({ q: 'codex', sort: 'title', dir: 'asc' }).pageItems),
    ).toEqual([2, 3]);
    expect(ids(view({ q: 'tribute' }).pageItems)).toEqual([1]);
    expect(ids(view({ q: 'map 10' }).pageItems)).toEqual([4]);
  });

  it('filters by owner, tags (all of them) and media type', () => {
    expect(ids(view({ owner: 'shared' }).pageItems)).toEqual([5, 2]);
    expect(ids(view({ owner: 'mine' }).pageItems)).toEqual([4, 3, 1]);
    expect(ids(view({ tags: ['AZTEC'] }).pageItems)).toEqual([2, 1]);
    expect(ids(view({ tags: ['aztec', 'tribute'] }).pageItems)).toEqual([1]);
    expect(ids(view({ types: ['image', 'audio'] }).pageItems)).toEqual([5]);
  });

  it('filters by update date', () => {
    // Item n was updated 10 - n days ago.
    expect(ids(view({ updated: '7d' }).pageItems)).toEqual([5, 4, 3]);
  });

  it('sorts titles in natural order and by creation date', () => {
    expect(
      ids(view({ q: 'map', sort: 'title', dir: 'asc' }).pageItems),
    ).toEqual([5, 4]);
    expect(ids(view({ sort: 'created_at', dir: 'asc' }).pageItems)).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });

  it('lists every tag once, whatever the filters', () => {
    expect(view({ q: 'map' }).availableTags).toEqual(['aztec', 'tribute']);
  });

  it('gives every match, sorted, for the table view', () => {
    const result = view({ size: 2, owner: 'mine' });
    expect(ids(result.allItems)).toEqual([4, 3, 1]);
    expect(result.total).toBe(3);
  });
});
