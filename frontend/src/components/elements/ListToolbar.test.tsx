import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { ListToolbar, SEARCH_DEBOUNCE_MS } from './ListToolbar.tsx';
import { PaginationControls } from './Pagination.tsx';
import { useListView } from '../../utils/customHooks/useListView.ts';
import { ListViewItem } from '../../utils/listView.ts';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options && 'total' in options
        ? `${options.from}-${options.to}/${options.total}`
        : key,
  }),
}));

const items: ListViewItem[] = Array.from({ length: 25 }, (_, i) => ({
  id: i + 1,
  title: i < 3 ? `Codex ${i + 1}` : `Item ${i + 1}`,
  tags: i === 0 ? ['aztec'] : [],
  shared: i % 2 === 1,
  updated_at: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
}));

// Some test environments (CI) have no localStorage: use an in-memory one.
const memoryStorage = (() => {
  let stored: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in stored ? stored[key] : null),
    setItem: (key: string, value: string) => {
      stored[key] = String(value);
    },
    removeItem: (key: string) => {
      delete stored[key];
    },
    clear: () => {
      stored = {};
    },
  };
})();

const urls: string[] = [];
const Url = () => {
  const location = useLocation();
  urls.push(location.search);
  return <output data-testid="url">{location.search}</output>;
};

const List = () => {
  const view = useListView('test', items);
  return (
    <>
      <ListToolbar view={view} searchLabel="search" itemsLabel="items" />
      <ul data-testid="items">
        {view.pageItems.map((item) => (
          <li key={item.id}>{item.title}</li>
        ))}
      </ul>
      <PaginationControls
        currentPage={view.page}
        totalPages={view.totalPages}
        onPageChange={view.setPage}
        total={view.total}
        pageSize={view.state.size}
        onPageSizeChange={view.setPageSize}
      />
      <Url />
    </>
  );
};

const renderList = (url = '/') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <List />
    </MemoryRouter>,
  );

const titles = () =>
  within(screen.getByTestId('items'))
    .getAllByRole('listitem')
    .map((li) => li.textContent);
const url = () => screen.getByTestId('url').textContent;

describe('ListToolbar with useListView', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
    });
    window.localStorage.clear();
    urls.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('shows 20 items, newest first, and the count', () => {
    renderList();
    expect(titles()).toHaveLength(20);
    expect(titles()[0]).toBe('Item 25');
    expect(screen.getByTestId('list-count')).toHaveTextContent('1-20/25');
  });

  it('reads the view from the URL', () => {
    renderList('/?q=codex&sort=title&page=1');
    expect(titles()).toEqual(['Codex 1', 'Codex 2', 'Codex 3']);
    expect(screen.getByLabelText('search')).toHaveValue('codex');
  });

  it('searches once the typing pauses, and goes back to page 1', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderList('/?page=2');
    await u.type(screen.getByLabelText('search'), 'codex');
    expect(url()).toBe('?page=2');
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS));
    await waitFor(() => expect(url()).toBe('?q=codex'));
    expect(titles()).toEqual(['Codex 3', 'Codex 2', 'Codex 1']);
    // One URL change for the whole word, not one per key.
    expect(urls.filter((search) => search.startsWith('?q=c'))).toEqual(
      expect.arrayContaining(['?q=codex']),
    );
    expect(new Set(urls.filter((s) => s.startsWith('?q='))).size).toBe(1);
  });

  it('drops a pending search when the filters are cleared', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderList('/?owner=shared');
    await u.type(screen.getByLabelText('search'), 'cod');
    await u.click(screen.getByText('list.clearAll'));
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS * 2));
    await waitFor(() => expect(url()).toBe(''));
    expect(screen.getByLabelText('search')).toHaveValue('');
    expect(titles()).toHaveLength(20);
  });

  it('filters by owner and removes the filter with its chip', async () => {
    const u = userEvent.setup();
    renderList();
    await u.click(screen.getByRole('button', { name: 'list.owner.shared' }));
    await waitFor(() => expect(url()).toBe('?owner=shared'));
    expect(screen.getByTestId('list-count')).toHaveTextContent('1-12/12');
    const chip = screen.getByText('list.owner.shared', { selector: 'span' });
    await u.click(chip.parentElement!.querySelector('svg')!);
    await waitFor(() => expect(url()).toBe(''));
  });

  it('goes back to page 1 when the sort changes, and sets its direction', async () => {
    const u = userEvent.setup();
    renderList('/?page=2');
    await u.click(screen.getByRole('combobox', { name: 'sort_by' }));
    await u.click(screen.getByRole('option', { name: 'list.sort.title' }));
    await waitFor(() => expect(url()).toBe('?sort=title'));
    expect(titles()[0]).toBe('Codex 1');
    await u.click(screen.getByRole('button', { name: 'sortAsc' }));
    await waitFor(() => expect(url()).toBe('?sort=title&dir=desc'));
  });

  it('keeps the page in the URL and remembers the page size', async () => {
    const u = userEvent.setup();
    const { unmount } = renderList();
    await u.click(screen.getByRole('button', { name: /page 2/i }));
    await waitFor(() => expect(url()).toBe('?page=2'));
    expect(titles()).toHaveLength(5);

    await u.click(screen.getByRole('combobox', { name: 'list.rowsPerPage' }));
    await u.click(screen.getByRole('option', { name: '10' }));
    await waitFor(() => expect(url()).toBe(''));
    expect(titles()).toHaveLength(10);
    unmount();

    renderList();
    expect(titles()).toHaveLength(10);
  });

  it('serves the last page when the URL asks for one past the end', () => {
    renderList('/?page=9');
    expect(titles()).toHaveLength(5);
    expect(screen.getByTestId('list-count')).toHaveTextContent('21-25/25');
  });
});
