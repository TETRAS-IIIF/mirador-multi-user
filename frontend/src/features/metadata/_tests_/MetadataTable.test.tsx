import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import toast from 'react-hot-toast';
import { renderWithProviders } from '../../../test/test-utils';
import { ITEM_RIGHTS, OBJECT_TYPES } from '../../../utils/mmu_types';
import { MetadataTable } from '../components/MetadataTable';
import { saveMetadataForItem } from '../api/createMetadataForItem';
import { fetchMetadataForObject } from '../api/gettingMetadataForObject';

vi.mock('react-hot-toast', () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  });
  return { default: toast };
});
vi.mock('../api/getMetadataFormat.ts', () => ({
  getMetadataFormat: vi.fn(async () => [
    {
      id: 1,
      title: 'Dublin Core',
      metadata: [
        { term: 'subject', label: 'Subject' },
        { term: 'language', label: 'Language' },
      ],
    },
  ]),
}));
vi.mock('../api/gettingMetadataForObject.ts', () => ({
  fetchMetadataForObject: vi.fn(async (id: number) =>
    id === 1
      ? [{ title: 'Dublin Core', metadata: { subject: 'Maps', rights: 'CC0' } }]
      : [],
  ),
}));
vi.mock('../api/createMetadataForItem.ts', () => ({
  saveMetadataForItem: vi.fn(async () => undefined),
}));

const items = [
  { id: 1, title: 'Codex A', rights: ITEM_RIGHTS.ADMIN },
  { id: 2, title: 'Codex B', rights: ITEM_RIGHTS.EDITOR },
  { id: 3, title: 'Codex C', rights: ITEM_RIGHTS.READER },
];

const renderTable = async () => {
  const onClose = vi.fn();
  renderWithProviders(
    <MetadataTable
      items={items}
      objectType={OBJECT_TYPES.MANIFEST}
      userId={7}
      onClose={onClose}
    />,
  );
  await screen.findByRole('grid');
  // Every row loaded: the first one shows its saved value.
  await screen.findByText('Maps');
  return onClose;
};

const cell = (title: string, label: string) =>
  screen.getByRole('gridcell', { name: `${title}, ${label}` });
const editor = (title: string, label: string) =>
  screen.getByRole('textbox', { name: `${title}, ${label}` });
const leavePage = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('MetadataTable', () => {
  beforeEach(() => {
    vi.mocked(saveMetadataForItem).mockClear();
    vi.mocked(saveMetadataForItem).mockResolvedValue(undefined);
    vi.mocked(toast.error).mockClear();
  });

  it('shows one row per item and one column per term', async () => {
    await renderTable();
    expect(screen.getByRole('columnheader', { name: 'Subject' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Language' })).toBeTruthy();
    expect(cell('Codex A', 'Subject').textContent).toBe('Maps');
    expect(
      screen.getByText('Read only: you cannot edit this item.'),
    ).toBeTruthy();
  });

  it('edits cells with the keyboard: typing, Enter, Tab, Escape, arrows', async () => {
    await renderTable();
    const first = cell('Codex A', 'Subject');
    fireEvent.click(first);
    first.focus();

    // Arrows move the active cell.
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cell('Codex A', 'Language'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(first);

    // Typing starts editing; Enter keeps the value and goes down.
    fireEvent.keyDown(first, { key: 'H' });
    const input = editor('Codex A', 'Subject');
    expect((input as HTMLInputElement).value).toBe('H');
    fireEvent.change(input, { target: { value: 'History' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(cell('Codex A', 'Subject').textContent).toBe('History');
    expect(cell('Codex A', 'Subject').getAttribute('data-unsaved')).toBe(
      'true',
    );
    expect(document.activeElement).toBe(cell('Codex B', 'Subject'));

    // Enter edits the current value; Tab keeps it and goes right.
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    const second = editor('Codex B', 'Subject');
    fireEvent.change(second, { target: { value: 'Astronomy' } });
    fireEvent.keyDown(second, { key: 'Tab' });
    expect(cell('Codex B', 'Subject').textContent).toBe('Astronomy');
    expect(document.activeElement).toBe(cell('Codex B', 'Language'));

    // Escape cancels the edit.
    fireEvent.keyDown(document.activeElement!, { key: 'F2' });
    const third = editor('Codex B', 'Language');
    fireEvent.change(third, { target: { value: 'nah' } });
    fireEvent.keyDown(third, { key: 'Escape' });
    expect(cell('Codex B', 'Language').textContent).toBe('');
    expect(cell('Codex B', 'Language').getAttribute('data-unsaved')).toBe(null);
    expect(screen.getByText('2 rows not saved yet')).toBeTruthy();
  });

  it('does not edit a read-only row', async () => {
    await renderTable();
    const readOnly = cell('Codex C', 'Subject');
    fireEvent.click(readOnly);
    fireEvent.keyDown(readOnly, { key: 'x' });
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('saves a row with its saved values and the edited cells', async () => {
    await renderTable();
    const language = cell('Codex A', 'Language');
    fireEvent.doubleClick(language);
    const input = editor('Codex A', 'Language');
    fireEvent.change(input, { target: { value: 'nah' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const row = screen.getByTestId('metadata-row-1');
    fireEvent.click(within(row).getByRole('button', { name: /save codex a/i }));

    await waitFor(() => expect(within(row).getByText('Saved ✓')).toBeTruthy());
    expect(saveMetadataForItem).toHaveBeenCalledWith(
      OBJECT_TYPES.MANIFEST,
      1,
      'Dublin Core',
      { subject: 'Maps', rights: 'CC0', language: 'nah' },
      7,
    );
    expect(cell('Codex A', 'Language').getAttribute('data-unsaved')).toBe(null);
    // Only the edited row was saved.
    expect(saveMetadataForItem).toHaveBeenCalledTimes(1);
  });

  it('keeps the edits and offers Retry when the save fails', async () => {
    vi.mocked(saveMetadataForItem).mockRejectedValueOnce(new Error('500'));
    await renderTable();
    const subject = cell('Codex B', 'Subject');
    fireEvent.click(subject);
    fireEvent.keyDown(subject, { key: 'Enter' });
    const input = editor('Codex B', 'Subject');
    fireEvent.change(input, { target: { value: 'Botany' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const row = screen.getByTestId('metadata-row-2');
    fireEvent.click(within(row).getByRole('button', { name: /save codex b/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(cell('Codex B', 'Subject').textContent).toBe('Botany');
    const retry = within(row).getByRole('button', { name: /retry codex b/i });
    fireEvent.click(retry);
    await waitFor(() => expect(within(row).getByText('Saved ✓')).toBeTruthy());
  });

  it('fills the cells below from a column pasted from a spreadsheet', async () => {
    await renderTable();
    const subject = cell('Codex A', 'Subject');
    fireEvent.click(subject);
    fireEvent.paste(subject, {
      clipboardData: {
        getData: () => 'Law\tes\r\nMedicine\tfr\r\nSkipped\r\n',
      },
    });
    expect(cell('Codex A', 'Subject').textContent).toBe('Law');
    expect(cell('Codex A', 'Language').textContent).toBe('es');
    expect(cell('Codex B', 'Subject').textContent).toBe('Medicine');
    expect(cell('Codex B', 'Language').textContent).toBe('fr');
    // The read-only row is left alone.
    expect(cell('Codex C', 'Subject').textContent).toBe('');
  });

  it('asks before leaving with unsaved rows, and undoes a row', async () => {
    const onClose = await renderTable();
    expect(leavePage()).toBe(false);

    const subject = cell('Codex B', 'Subject');
    fireEvent.click(subject);
    fireEvent.keyDown(subject, { key: 'z' });
    fireEvent.keyDown(editor('Codex B', 'Subject'), { key: 'Enter' });
    expect(leavePage()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Back to cards' }));
    expect(await screen.findByText('Discard unsaved changes?')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() =>
      expect(screen.queryByText('Discard unsaved changes?')).toBeNull(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Undo changes' }));
    expect(cell('Codex B', 'Subject').textContent).toBe('');
    expect(leavePage()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Back to cards' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('pages through every item and keeps unsaved edits across pages', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      title: `Item ${i + 1}`,
      rights: ITEM_RIGHTS.ADMIN,
    }));
    renderWithProviders(
      <MetadataTable
        items={many}
        objectType={OBJECT_TYPES.MANIFEST}
        userId={7}
        onClose={vi.fn()}
      />,
    );
    await screen.findByText('Maps');
    // 25 rows a page: only their metadata is loaded.
    expect(screen.getByText('1–25 of 30')).toBeTruthy();
    expect(screen.queryByTestId('metadata-row-26')).toBeNull();
    await waitFor(() =>
      expect(cell('Item 2', 'Subject').getAttribute('aria-readonly')).toBe(
        'false',
      ),
    );
    expect(fetchMetadataForObject).not.toHaveBeenCalledWith(
      26,
      OBJECT_TYPES.MANIFEST,
    );

    // An edit on the first page.
    fireEvent.keyDown(cell('Item 2', 'Subject'), { key: 'X' });
    fireEvent.keyDown(editor('Item 2', 'Subject'), { key: 'Enter' });
    expect(cell('Item 2', 'Subject').textContent).toBe('X');

    // The next page shows the last items.
    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    expect(await screen.findByTestId('metadata-row-30')).toBeTruthy();
    expect(screen.queryByTestId('metadata-row-2')).toBeNull();
    expect(screen.getByText('26–30 of 30')).toBeTruthy();
    expect(fetchMetadataForObject).toHaveBeenCalledWith(
      26,
      OBJECT_TYPES.MANIFEST,
    );
    expect(screen.getByText('1 row not saved yet')).toBeTruthy();
    expect(leavePage()).toBe(true);

    // Back on the first page: the edit is still there.
    fireEvent.click(screen.getByRole('button', { name: /previous page/i }));
    expect(cell('Item 2', 'Subject').textContent).toBe('X');
    expect(cell('Item 2', 'Subject').getAttribute('data-unsaved')).toBe('true');

    // A larger page shows every row.
    fireEvent.mouseDown(
      screen.getByRole('combobox', { name: /rows per page/i }),
    );
    fireEvent.click(await screen.findByRole('option', { name: '50' }));
    expect(await screen.findByTestId('metadata-row-30')).toBeTruthy();
    expect(screen.getByTestId('metadata-row-1')).toBeTruthy();
    expect(cell('Item 2', 'Subject').textContent).toBe('X');
  });
});
