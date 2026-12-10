import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, createEvent, fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import JsonEditorWithControls from './jsonAvancedEditor';

type EditorProps = {
  data: unknown;
  setData: (next: unknown) => void;
  searchText?: string;
  externalTriggers?: {
    collapse?: { path: unknown[]; collapsed: boolean }[];
    edit?: { path: unknown[] };
  };
};

// Keep the props the editor received last, to play the library's role.
let lastEditorProps: EditorProps | undefined;

vi.mock('json-edit-react', () => ({
  JsonEditor: (props: EditorProps) => {
    lastEditorProps = props;
    return <div data-testid="json-editor" />;
  },
}));

const manifest = {
  id: 'https://example.org/manifest.json',
  label: { en: ['Seminar 2027'] },
  type: 'Manifest',
  items: [{ id: 'canvas-1', type: 'Canvas' }],
};

/** What the library does on an edit: hands back the data it was given, changed. */
const editLabel = (value: string) => {
  const current = lastEditorProps!.data as typeof manifest;
  act(() => {
    lastEditorProps!.setData({ ...current, label: { en: [value] } });
  });
};

describe('the manifest JSON editor', () => {
  beforeEach(() => {
    lastEditorProps = undefined;
  });

  it('saves the full manifest, not the filtered tree, after an edit', () => {
    const onUpdate = vi.fn();
    renderWithProviders(
      <JsonEditorWithControls initialData={manifest} onUpdate={onUpdate} />,
    );

    fireEvent.change(screen.getByPlaceholderText('Search...'), {
      target: { value: 'seminar' },
    });
    editLabel('Seminar 2028');

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate.mock.calls[0][0].newData).toEqual({
      ...manifest,
      label: { en: ['Seminar 2028'] },
    });
  });

  it('saves the restored manifest on undo and redo', () => {
    const onUpdate = vi.fn();
    renderWithProviders(
      <JsonEditorWithControls initialData={manifest} onUpdate={onUpdate} />,
    );
    editLabel('Seminar 2028');
    onUpdate.mockClear();

    fireEvent.click(screen.getByTitle('Undo'));
    expect(onUpdate).toHaveBeenLastCalledWith({ newData: manifest });

    fireEvent.click(screen.getByTitle('Redo'));
    expect(onUpdate).toHaveBeenLastCalledWith({
      newData: { ...manifest, label: { en: ['Seminar 2028'] } },
    });
  });
});

describe('the JSON editor undo/redo keys', () => {
  const renderEditedInModal = () => {
    const onUpdate = vi.fn();
    renderWithProviders(
      <div>
        <input aria-label="Other field" />
        <JsonEditorWithControls initialData={manifest} onUpdate={onUpdate} />
      </div>,
    );
    editLabel('Seminar 2028');
    onUpdate.mockClear();
    return onUpdate;
  };

  it('leave Ctrl+Z to a text field outside the editor', () => {
    const onUpdate = renderEditedInModal();
    const event = createEvent.keyDown(screen.getByLabelText('Other field'), {
      key: 'z',
      ctrlKey: true,
    });
    fireEvent(screen.getByLabelText('Other field'), event);

    expect(event.defaultPrevented).toBe(false);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('leave Ctrl+Z to the search field', () => {
    const onUpdate = renderEditedInModal();
    const search = screen.getByPlaceholderText('Search...');
    const event = createEvent.keyDown(search, { key: 'z', ctrlKey: true });
    fireEvent(search, event);

    expect(event.defaultPrevented).toBe(false);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('undo and redo the JSON when pressed in the editor', () => {
    const onUpdate = renderEditedInModal();
    const area = screen.getByTestId('json-editor-area');

    const undoEvent = createEvent.keyDown(area, { key: 'z', ctrlKey: true });
    fireEvent(area, undoEvent);
    expect(undoEvent.defaultPrevented).toBe(true);
    expect(onUpdate).toHaveBeenLastCalledWith({ newData: manifest });

    fireEvent.keyDown(area, { key: 'y', ctrlKey: true });
    expect(onUpdate).toHaveBeenLastCalledWith({
      newData: { ...manifest, label: { en: ['Seminar 2028'] } },
    });
  });

  it('opens the tree at a JSON Pointer given by the footer', () => {
    renderWithProviders(
      <JsonEditorWithControls
        initialData={manifest}
        toolbarExtra={() => <button type="button">Extra</button>}
        footer={(data, showPath) => (
          <>
            <button type="button" onClick={() => showPath('/label/en/0')}>
              label
            </button>
            <button type="button" onClick={() => showPath('/items/0/width')}>
              width
            </button>
            <span data-testid="footer-data">{JSON.stringify(data)}</span>
          </>
        )}
      />,
    );
    expect(screen.getByRole('button', { name: 'Extra' })).toBeTruthy();
    expect(screen.getByTestId('footer-data').textContent).toContain(
      'Seminar 2027',
    );
    fireEvent.change(screen.getByPlaceholderText('Search...'), {
      target: { value: 'seminar' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'label' }));
    // The search is cleared, the path unfolded and the value edited.
    expect(lastEditorProps!.searchText).toBe('');
    expect(lastEditorProps!.externalTriggers!.collapse).toEqual([
      { path: [], collapsed: true, includeChildren: true },
      { path: [], collapsed: false, includeChildren: false },
      { path: ['label'], collapsed: false, includeChildren: false },
      { path: ['label', 'en'], collapsed: false, includeChildren: false },
    ]);
    expect(lastEditorProps!.externalTriggers!.edit).toEqual({
      path: ['label', 'en', 0],
    });

    // A missing value: its parent is unfolded, nothing is edited.
    fireEvent.click(screen.getByRole('button', { name: 'width' }));
    expect(lastEditorProps!.externalTriggers!.collapse).toEqual([
      { path: [], collapsed: true, includeChildren: true },
      { path: [], collapsed: false, includeChildren: false },
      { path: ['items'], collapsed: false, includeChildren: false },
      { path: ['items', 0], collapsed: false, includeChildren: false },
    ]);
    expect(lastEditorProps!.externalTriggers!.edit).toBeUndefined();
  });
});
