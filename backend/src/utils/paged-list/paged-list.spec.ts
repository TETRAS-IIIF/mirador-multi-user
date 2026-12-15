import {
  pageList,
  parseListQuery,
  PagedList,
  ListableItem,
} from './paged-list';

const item = (
  id: number,
  title: string,
  extra: Partial<ListableItem> = {},
): ListableItem => ({
  id,
  title,
  description: '',
  tags: [],
  shared: false,
  created_at: new Date(Date.UTC(2026, 0, id)),
  updated_at: new Date(Date.UTC(2026, 5, id)),
  ...extra,
});

const ITEMS = [
  item(1, 'Códice Mendoza', { tags: ['aztec', 'tribute'] }),
  item(2, 'codex Xolotl', { tags: ['Aztec'], shared: true }),
  item(3, 'Florentine', { description: 'Book XII of the codex' }),
  item(4, 'Map 10', { mediaTypes: 'video', origin: 'link' }),
  item(5, 'Map 2', { mediaTypes: 'image', origin: 'upload', shared: true }),
];

const paged = (query: Record<string, string>) =>
  pageList(ITEMS, query) as PagedList<ListableItem>;
const ids = (list: ListableItem[]) => list.map((i) => i.id);

describe('pageList', () => {
  it('keeps the old answer (the same array, same order) without parameters', () => {
    expect(pageList(ITEMS)).toBe(ITEMS);
    expect(pageList(ITEMS, {})).toBe(ITEMS);
  });

  it('pages by updated_at desc by default and reports the total', () => {
    const result = paged({ page: '1', size: '2' });
    expect(ids(result.items)).toEqual([5, 4]);
    expect(result).toMatchObject({ total: 5, page: 1, size: 2 });
    expect(ids(paged({ page: '3', size: '2' }).items)).toEqual([1]);
  });

  it('serves the last page when the requested page is past the end', () => {
    const result = paged({ page: '9', size: '2' });
    expect(result.page).toBe(3);
    expect(ids(result.items)).toEqual([1]);
  });

  it('serves page 1 of an empty result', () => {
    const result = paged({ page: '4', q: 'nothing matches' });
    expect(result).toMatchObject({ items: [], total: 0, page: 1 });
  });

  it('caps the page size', () => {
    expect(parseListQuery({ size: '5000' }).size).toBe(100);
  });

  it('searches title, description and tags, ignoring case and accents', () => {
    expect(ids(paged({ size: '10', q: 'CODICE' }).items)).toEqual([1]);
    expect(ids(paged({ size: '10', q: 'codex', sort: 'title' }).items)).toEqual(
      [2, 3],
    );
    expect(ids(paged({ size: '10', q: 'tribute' }).items)).toEqual([1]);
    expect(ids(paged({ size: '10', q: 'map 10' }).items)).toEqual([4]);
  });

  it('filters by ownership', () => {
    expect(ids(paged({ size: '10', owner: 'shared' }).items)).toEqual([5, 2]);
    expect(ids(paged({ size: '10', owner: 'mine' }).items)).toEqual([4, 3, 1]);
  });

  it('filters by tags (all of them), media type and origin', () => {
    expect(ids(paged({ size: '10', tags: 'aztec' }).items)).toEqual([2, 1]);
    expect(ids(paged({ size: '10', tags: 'aztec,tribute' }).items)).toEqual([
      1,
    ]);
    expect(ids(paged({ size: '10', type: 'image,audio' }).items)).toEqual([5]);
    expect(ids(paged({ size: '10', origin: 'link' }).items)).toEqual([4]);
  });

  it('filters by update date, the end date covering its whole day', () => {
    const result = paged({
      size: '10',
      updatedFrom: '2026-06-02',
      updatedTo: '2026-06-03',
    });
    expect(ids(result.items)).toEqual([3, 2]);
  });

  it('sorts by title with a natural order, and by creation date', () => {
    expect(ids(paged({ size: '10', sort: 'title', q: 'map' }).items)).toEqual([
      5, 4,
    ]);
    expect(
      ids(paged({ size: '10', sort: 'created_at', dir: 'asc' }).items),
    ).toEqual([1, 2, 3, 4, 5]);
  });

  it('lists every tag of the user, whatever the filters', () => {
    expect(paged({ size: '1', q: 'map' }).tags).toEqual(['aztec', 'tribute']);
  });

  it('sorts the plain array when asked, without paging it', () => {
    const result = pageList(ITEMS, { sort: 'title' }) as ListableItem[];
    expect(ids(result)).toEqual([2, 1, 3, 5, 4]);
  });
});
