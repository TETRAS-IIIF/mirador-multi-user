import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  configure as configureTestingLibrary,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationSearchRow } from '../../mirador/api/annotationApi';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { Project } from '../../projects/types/types';
import { descriptionOf, withDescription } from '../descriptionEdit';
import { reviewAction } from '../hooks/useReviewKeyboard';

// These tests render the whole page: slow with coverage on CI.
vi.setConfig({ testTimeout: 30_000 });
configureTestingLibrary({ asyncUtilTimeout: 4_000 });

vi.mock('../../projects/hooks/useOpenProject', () => ({
  useOpenProject: () => ({
    openProject: vi.fn(),
    openModalConfirmReopenProject: false,
    setOpenModalConfirmReopenProject: vi.fn(),
    confirmForceOpen: vi.fn(),
    cancelForceOpen: vi.fn(),
  }),
}));

describe('description of an annotation', () => {
  const content = {
    id: 'a1',
    motivation: 'commenting',
    body: [
      {
        type: 'TextualBody',
        purpose: 'describing',
        format: 'text/html',
        value: '<p>first <strong>bold</strong></p><p>second</p>',
      },
      { type: 'TextualBody', purpose: 'tagging', value: 'tag' },
      { purpose: 'assessing', value: 'Uncertain: the date' },
    ],
    maeData: {
      templateType: 'multiple_body',
      textBody: { purpose: 'describing', value: '<p>old</p>' },
    },
    target: 'https://example.org/canvas/1',
  };

  it('reads it as plain text, paragraphs kept', () => {
    expect(descriptionOf(content)).toEqual({
      html: '<p>first <strong>bold</strong></p><p>second</p>',
      text: 'first bold\n\nsecond',
    });
  });

  it('writes paragraphs and keeps tags, note, target and editor copy in step', () => {
    const next = withDescription(content, 'one <b>\nline\n\ntwo')!;
    const html = '<p>one &lt;b&gt;<br>line</p><p>two</p>';
    expect(next.body).toEqual([
      { ...content.body[0], value: html },
      content.body[1],
      content.body[2],
    ]);
    expect(next.maeData.textBody).toEqual({
      purpose: 'describing',
      value: html,
    });
    expect(next.target).toBe(content.target);
    expect(content.body[0].value).toContain('<strong>');
  });

  it('keeps a single body object an object, and plain text plain', () => {
    const next = withDescription(
      { body: { type: 'TextualBody', format: 'text/plain', value: 'a' } },
      ' b <c> ',
    )!;
    expect(next.body).toEqual({
      type: 'TextualBody',
      format: 'text/plain',
      value: 'b <c>',
    });
  });

  it('adds a description to an annotation with tags only', () => {
    const next = withDescription(
      { body: [{ purpose: 'tagging', value: 't' }] },
      'new',
    )!;
    expect(next.body).toEqual([
      {
        type: 'TextualBody',
        purpose: 'describing',
        format: 'text/html',
        value: '<p>new</p>',
      },
      { purpose: 'tagging', value: 't' },
    ]);
  });

  it('leaves to the full editor what it cannot tell apart', () => {
    const two = { body: [{ value: 'a' }, { value: 'b' }] };
    const image = { body: { type: 'Image', id: 'https://x/img.jpg' } };
    const tagging = { motivation: 'tagging', body: { value: 't' } };
    const bodyValue = { bodyValue: 'text' };
    for (const c of [two, image, tagging, bodyValue]) {
      expect(descriptionOf(c)).toBeNull();
      expect(withDescription(c, 'x')).toBeNull();
    }
  });

  it('has a shortcut that no other review action uses', () => {
    const key = (k: string) =>
      reviewAction({ key: k, ctrlKey: false, metaKey: false, altKey: false });
    expect(key('d')).toBe('describe');
    expect(key('D')).toBe('describe');
  });
});

const row = (
  id: string,
  patch: Partial<AnnotationSearchRow> = {},
): AnnotationSearchRow => ({
  id,
  rowId: 1,
  projectId: 7,
  annotationPageId: 'https://example.org/canvas/1/annotationPage',
  status: 'published',
  origin: 'human',
  batchId: null,
  model: null,
  editedByHuman: false,
  uncertain: false,
  createdById: 3,
  acceptedById: null,
  createdAt: '2026-11-29T10:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.000Z',
  content: {
    id,
    type: 'Annotation',
    motivation: 'commenting',
    body: [
      {
        type: 'TextualBody',
        purpose: 'describing',
        format: 'text/html',
        value: `<p>text of ${id}</p>`,
      },
      { type: 'TextualBody', purpose: 'tagging', value: 'kept' },
    ],
    target: 'https://example.org/canvas/1',
  },
  ...patch,
});

describe('editing the description in the preview', () => {
  afterEach(() => vi.unstubAllGlobals());

  const setup = (rights = 'editor', body?: unknown[]) => {
    const calls: { url: string; method: string; body?: string }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        calls.push({ url, method, body: init?.body as string | undefined });
        if (url.includes('/search/facets')) {
          return Response.json({
            creators: [],
            tags: [],
            canvases: [],
            models: [],
            batches: [],
            drafts: 0,
            uncertainDrafts: 0,
          });
        }
        if (url.includes('/annotation/search')) {
          return Response.json({
            items: body
              ? [
                  row('d1', {
                    content: { ...row('d1').content, body },
                  }),
                  row('d2'),
                ]
              : [row('d1'), row('d2')],
            total: 2,
            page: 0,
            pageSize: 50,
          });
        }
        if (method === 'PATCH') return Response.json({});
        return new Response('{}', { status: 404 });
      }),
    );
    renderWithProviders(
      <MemoryRouter>
        <AnnotationsContent
          userProjects={[
            { id: 7, title: 'Seven', rights } as unknown as Project,
          ]}
          setSelectedProjectId={() => undefined}
          handleSetMiradorState={() => undefined}
          showProjects={() => undefined}
        />
      </MemoryRouter>,
    );
    return calls;
  };

  const openPanel = async (text = 'text of d1') => {
    const cell = await waitFor(() => {
      const found = screen
        .getAllByText(text)
        .map((el) => el.closest('tr'))
        .find(Boolean);
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(cell);
    return screen.findByTestId('annotation-detail-panel');
  };

  it('saves with Ctrl+Enter, without page shortcuts firing while typing', async () => {
    const calls = setup();
    const panel = await openPanel();

    fireEvent.click(within(panel).getByTestId('panel-description'));
    const field = within(panel).getByLabelText('Description');
    // Letters that are page shortcuts type text, nothing else.
    fireEvent.keyDown(field, { key: 'j' });
    fireEvent.keyDown(field, { key: 'e' });
    fireEvent.change(field, { target: { value: 'new text\n\nsecond' } });
    expect(within(panel).getByText('1 / 2')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true),
    );
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.url).toMatch(/\/7\/d1$/);
    const sent = JSON.parse(patch.body!);
    expect(sent.content.body).toEqual([
      {
        type: 'TextualBody',
        purpose: 'describing',
        format: 'text/html',
        value: '<p>new text</p><p>second</p>',
      },
      { type: 'TextualBody', purpose: 'tagging', value: 'kept' },
    ]);
    await waitFor(() =>
      expect(within(panel).queryByTestId('description-editor')).toBeNull(),
    );
  });

  it('opens with D and cancels with Esc, panel still open', async () => {
    const calls = setup();
    const panel = await openPanel();

    fireEvent.keyDown(document.body, { key: 'd' });
    const field = await within(panel).findByLabelText('Description');
    fireEvent.change(field, { target: { value: 'not saved' } });
    fireEvent.keyDown(field, { key: 'Escape' });

    expect(within(panel).queryByTestId('description-editor')).toBeNull();
    expect(screen.getByTestId('annotation-detail-panel')).toBeTruthy();
    expect(within(panel).getByText('text of d1')).toBeTruthy();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('keeps the shortcuts when the description needs the full editor', async () => {
    setup('editor', [{ value: 'one' }, { value: 'two' }]);
    const panel = await openPanel('one');
    expect(within(panel).queryByTestId('panel-description')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'd' });
    expect(within(panel).queryByTestId('description-editor')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'j' });
    await waitFor(() => expect(within(panel).getByText('2 / 2')).toBeTruthy());
  });

  it('shows plain text to readers', async () => {
    setup('reader');
    const panel = await openPanel();
    expect(within(panel).getByText('text of d1')).toBeTruthy();
    expect(within(panel).queryByTestId('panel-description')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'd' });
    expect(within(panel).queryByTestId('description-editor')).toBeNull();
  });
});
