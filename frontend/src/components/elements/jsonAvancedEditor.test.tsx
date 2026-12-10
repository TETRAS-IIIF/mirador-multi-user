import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import JsonEditorWithControls from './jsonAvancedEditor';

type EditorProps = {
  data: unknown;
  setData: (next: unknown) => void;
  searchText?: string;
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
