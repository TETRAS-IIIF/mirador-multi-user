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

  describe('when someone else saved the annotation meanwhile', () => {
    const theirs = {
      ...annotation,
      body: [{ type: 'TextualBody', value: 'their text' }],
      'mmu:version': '5',
    };
    const anno = {
      ...annotation,
      projectId: 7,
      'mmu:version': '3',
    } as unknown as Annotation;

    /** PATCH: 409 first, then saved; GET: their version. */
    const stubServer = () => {
      let patches = 0;
      const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          patches += 1;
          return patches === 1
            ? Response.json({ message: 'conflict' }, { status: 409 })
            : Response.json({ id: 'a1', content: {} });
        }
        return Response.json({ id: 'a1', projectId: 7, content: theirs });
      });
      vi.stubGlobal('fetch', fetchMock);
      const patchBodies = () =>
        fetchMock.mock.calls
          .filter(([, init]) => init?.method === 'PATCH')
          .map(([, init]) => JSON.parse(String(init?.body)));
      return { patchBodies };
    };

    // The page reloads its list on a conflict, which re-renders the dialog.
    const renderPage = (onClose = vi.fn()) => {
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
      return onClose;
    };

    it('keeps the edits and offers the choices', async () => {
      stubServer();
      const onClose = renderPage();
      editAndSave();

      expect(
        await screen.findByText(/Someone else changed this annotation/),
      ).toBeTruthy();
      expect(screen.getByTestId('reloads').textContent).toBe('1');
      expect(onClose).not.toHaveBeenCalled();
      expect((screen.getByLabelText('json') as HTMLTextAreaElement).value).toBe(
        edited,
      );
      for (const name of [
        'See their version',
        'Keep mine and save',
        'Discard mine',
      ]) {
        expect(screen.getByRole('button', { name })).toBeTruthy();
      }
    });

    it('shows their version on request', async () => {
      stubServer();
      renderPage();
      editAndSave();

      fireEvent.click(
        await screen.findByRole('button', { name: 'See their version' }),
      );
      expect(
        screen.getByLabelText('Their version, as saved now:').textContent,
      ).toContain('their text');
    });

    it('"Keep mine" saves the edits over the new version and closes', async () => {
      const { patchBodies } = stubServer();
      const onClose = renderPage();
      editAndSave();

      fireEvent.click(
        await screen.findByRole('button', { name: 'Keep mine and save' }),
      );
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      const [first, second] = patchBodies();
      expect(first.expectedVersion).toBe('3');
      expect(second.expectedVersion).toBe('5');
      expect(second.content.motivation).toBe('tagging');
    });

    it('"Discard mine" puts their version in the editor', async () => {
      const { patchBodies } = stubServer();
      const onClose = renderPage();
      editAndSave();

      fireEvent.click(
        await screen.findByRole('button', { name: 'Discard mine' }),
      );
      const editor = screen.getByLabelText('json') as HTMLTextAreaElement;
      expect(editor.value).toContain('their text');
      expect(screen.queryByText(/Someone else changed/)).toBeNull();
      // Nothing left to lose: Escape closes at once.
      fireEvent.keyDown(editor, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(patchBodies()).toHaveLength(1);
    });
  });

  it('keeps the edits when the page passes a new but equal annotation', () => {
    const Page = () => {
      const [n, setN] = useState(0);
      return (
        <>
          <button onClick={() => setN(n + 1)}>rerender {n}</button>
          <AnnotationEditDialog
            // A new object on every render, as the review queue does.
            annotation={{ ...annotation, projectId: 7 } as Annotation}
            onClose={vi.fn()}
          />
        </>
      );
    };
    renderWithProviders(<Page />);
    fireEvent.change(screen.getByLabelText('json'), {
      target: { value: edited },
    });
    fireEvent.click(screen.getByText('rerender 0'));
    expect(screen.getByText('rerender 1')).toBeTruthy();
    expect((screen.getByLabelText('json') as HTMLTextAreaElement).value).toBe(
      edited,
    );
  });

  it('cannot be closed while saving, even when the JSON was not edited', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());

    fireEvent.keyDown(screen.getByLabelText('json'), { key: 'Escape' });
    const cancel = screen.getByRole('button', {
      name: 'Cancel',
    }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    fireEvent.click(cancel);
    expect(onClose).not.toHaveBeenCalled();

    finish();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
