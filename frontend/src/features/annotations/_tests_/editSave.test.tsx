import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationEditModal } from '../components/AnnotationEditModal';
import { AnnotationEditDialog } from '../components/AnnotationEditDialog';
import { Annotation } from '../types';

// The JSON editor, as a plain text area.
vi.mock('@monaco-editor/react', () => ({
  default: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (v: string) => void;
  }) => (
    <textarea
      aria-label="json"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const annotation = { id: 'a1', type: 'Annotation', body: [], target: 'c' };
const edited = JSON.stringify({ ...annotation, motivation: 'tagging' });

const editAndSave = () => {
  const editor = screen.getByLabelText('json') as HTMLTextAreaElement;
  fireEvent.change(editor, { target: { value: edited } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  return editor;
};

describe('saving from the annotation editor', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('closes only once the save succeeded', async () => {
    let finish: () => void = () => undefined;
    const onSave = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const onClose = vi.fn();
    renderWithProviders(
      <AnnotationEditModal
        open
        annotation={annotation}
        annotationId="a1"
        onClose={onClose}
        onSave={onSave}
      />,
    );
    editAndSave();

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]).toEqual([JSON.parse(edited)]);
    // Saving: not closed yet, no second save.
    expect(onClose).not.toHaveBeenCalled();
    expect(
      (screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    finish();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('stays open with the edits and the error when the save fails', async () => {
    const onSave = vi.fn(async () => {
      throw new Error('Server says no');
    });
    const onClose = vi.fn();
    renderWithProviders(
      <AnnotationEditModal
        open
        annotation={annotation}
        annotationId="a1"
        onClose={onClose}
        onSave={onSave}
      />,
    );
    const editor = editAndSave();

    expect(await screen.findByText('Server says no')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(editor.value).toBe(edited);
    expect(
      (screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it('keeps the edits when someone else saved the annotation meanwhile', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ message: 'conflict' }, { status: 409 }),
      ),
    );
    const onClose = vi.fn();
    const anno = {
      ...annotation,
      projectId: 7,
      'mmu:version': '3',
    } as unknown as Annotation;
    // The page reloads its list on a conflict, which re-renders the dialog.
    const Page = () => {
      const [reloads, setReloads] = useState(0);
      return (
        <>
          <span data-testid="reloads">{reloads}</span>
          <AnnotationEditDialog
            annotation={anno}
            onClose={onClose}
            onChanged={() => setReloads((n) => n + 1)}
          />
        </>
      );
    };
    renderWithProviders(<Page />);
    editAndSave();

    expect(
      await screen.findByText(/Someone else saved this annotation meanwhile/),
    ).toBeTruthy();
    expect(screen.getByTestId('reloads').textContent).toBe('1');
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText('json') as HTMLTextAreaElement).value).toBe(
      edited,
    );
  });
});
