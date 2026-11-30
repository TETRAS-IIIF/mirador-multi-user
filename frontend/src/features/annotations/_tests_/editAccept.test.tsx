import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { compareAnnotations, diffWords, textOf } from '../annotationDiff';
import { AnnotationChanges } from '../components/AnnotationChanges';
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

const content = (
  text: string,
  tags: string[] = [],
  target = 'c#xywh=0,0,1,1',
) => ({
  id: 'a1',
  type: 'Annotation',
  body: [
    { type: 'TextualBody', value: `<p>${text}</p>` },
    ...tags.map((value) => ({ purpose: 'tagging', value })),
    { purpose: 'assessing', value: 'Uncertain: x' },
  ],
  target,
});

describe('what a person changed', () => {
  it('diffs words', () => {
    expect(diffWords('a red boat', 'a blue boat')).toEqual([
      { kind: 'same', text: 'a ' },
      { kind: 'removed', text: 'red' },
      { kind: 'added', text: 'blue' },
      { kind: 'same', text: ' boat' },
    ]);
    expect(diffWords('', 'new')).toEqual([{ kind: 'added', text: 'new' }]);
  });

  it('compares text, tags and region, not the notes', () => {
    expect(textOf(content('Hello <b>you</b>'))).toBe('Hello you');
    const changes = compareAnnotations(
      content('a red boat', ['boat', 'sea']),
      content('a blue boat', ['boat', 'ship'], 'c#xywh=5,5,1,1'),
    );
    expect(changes).toMatchObject({
      textChanged: true,
      tagsAdded: ['ship'],
      tagsRemoved: ['sea'],
      targetChanged: true,
    });
    expect(
      compareAnnotations(content('same', ['t']), content('same', ['t'])),
    ).toMatchObject({
      textChanged: false,
      tagsAdded: [],
      tagsRemoved: [],
      targetChanged: false,
    });
  });
});

const draft: Annotation = {
  ...content('a red boat'),
  projectId: 7,
  'mmu:version': '3',
  mmu: {
    rowId: 1,
    annotationPageId: 'c/annotationPage',
    status: 'draft',
    origin: 'ai',
    batchId: null,
    model: 'claude-opus-5-5',
    editedByHuman: true,
    hasOriginal: true,
    uncertain: true,
    createdById: 1,
    acceptedById: null,
  },
};

describe('editing a draft', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the changes against the assistant version', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          original: content('a red boat', ['sea']),
          current: content('a blue boat'),
        }),
      ),
    );
    renderWithProviders(<AnnotationChanges anno={draft} />);
    const box = await screen.findByTestId('annotation-changes');
    expect(box.querySelector('del')?.textContent).toBe('red');
    expect(box.querySelector('ins')?.textContent).toBe('blue');
    expect(box.textContent).toContain('− sea');
  });

  it('saves and accepts in one request', async () => {
    const requests: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        requests.push({ url: String(url), init });
        return Response.json({ status: 'published' });
      }),
    );
    const onChanged = vi.fn();
    renderWithProviders(
      <AnnotationEditDialog
        annotation={draft}
        canAccept
        onClose={() => undefined}
        onChanged={onChanged}
      />,
    );
    const editor = screen.getByLabelText('json') as HTMLTextAreaElement;
    // The editor shows the W3C annotation only.
    expect(JSON.parse(editor.value)).not.toHaveProperty('mmu');
    fireEvent.change(editor, {
      target: { value: JSON.stringify(content('a blue boat')) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save and accept' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(requests).toHaveLength(1);
    expect(requests[0].init?.method).toBe('PATCH');
    const body = JSON.parse(String(requests[0].init?.body));
    expect(body).toMatchObject({ status: 'published', expectedVersion: '3' });
    expect(body.content.body[0].value).toBe('<p>a blue boat</p>');
  });

  it('offers "Save and accept" for drafts the user may accept only', () => {
    const { unmount } = renderWithProviders(
      <AnnotationEditDialog annotation={draft} onClose={() => undefined} />,
    );
    expect(
      screen.queryByRole('button', { name: 'Save and accept' }),
    ).toBeNull();
    unmount();
    renderWithProviders(
      <AnnotationEditDialog
        annotation={{ ...draft, mmu: { ...draft.mmu!, status: 'published' } }}
        canAccept
        onClose={() => undefined}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'Save and accept' }),
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });
});
