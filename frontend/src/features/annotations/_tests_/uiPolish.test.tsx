import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationSearchRow } from '../../mirador/api/annotationApi';
import { AnnotationsContent } from '../components/AnnotationsContent';
import { Project } from '../../projects/types/types';
import { changeTags, tagsOfAnnotation, withTags } from '../tagEdit';
import {
  setPendingAnnotation,
  takePendingAnnotation,
} from '../pendingAnnotation';
import { clearManifestCache, labelText } from '../regionPreview';
import { configure as configureTestingLibrary } from '@testing-library/react';

// These tests render the whole page: slow with coverage on CI.
vi.setConfig({ testTimeout: 30_000 });
configureTestingLibrary({ asyncUtilTimeout: 4_000 });

const openProject = vi.fn();
vi.mock('../../projects/hooks/useOpenProject', () => ({
  useOpenProject: () => ({
    openProject,
    openModalConfirmReopenProject: false,
    setOpenModalConfirmReopenProject: vi.fn(),
    confirmForceOpen: vi.fn(),
    cancelForceOpen: vi.fn(),
  }),
}));

describe('tags', () => {
  const content = {
    id: 'a',
    body: [
      { type: 'TextualBody', value: 'text' },
      { type: 'TextualBody', purpose: 'tagging', value: 'old' },
    ],
    maeData: { tags: [{ label: 'old', value: 'old' }], templateType: 'x' },
  };

  it('rewrites the tagging bodies and the editor copy', () => {
    const next = withTags(content, ['new', ' new ', 'two']);
    expect(tagsOfAnnotation(next)).toEqual(['new', 'two']);
    expect(next.body[0]).toEqual({ type: 'TextualBody', value: 'text' });
    expect(next.maeData).toEqual({
      tags: [
        { label: 'new', value: 'new' },
        { label: 'two', value: 'two' },
      ],
      templateType: 'x',
    });
    expect(withTags({ body: [] }, ['t'])).not.toHaveProperty('maeData');
  });

  it('adds and removes, and says when nothing changes', () => {
    expect(tagsOfAnnotation(changeTags(content, ['x'], ['old'])!)).toEqual([
      'x',
    ]);
    expect(changeTags(content, ['old'], [])).toBeNull();
    expect(changeTags(content, [], ['absent'])).toBeNull();
  });
});

describe('opening a project on an annotation', () => {
  it('hands the annotation over once, to that project only', () => {
    const anno = { id: 'a', canvasId: 'c', target: 'c#xywh=1,2,3,4' };
    setPendingAnnotation(7, anno);
    expect(takePendingAnnotation(8)).toBeNull();
    setPendingAnnotation(7, anno);
    expect(takePendingAnnotation(7)).toEqual(anno);
    expect(takePendingAnnotation(7)).toBeNull();
  });

  it('drops a request the project did not pick up in time', () => {
    vi.useFakeTimers();
    setPendingAnnotation(7, { id: 'a', canvasId: 'c', target: null });
    vi.advanceTimersByTime(61_000);
    expect(takePendingAnnotation(7)).toBeNull();
    vi.useRealTimers();
  });
});

describe('IIIF labels', () => {
  it('reads Presentation 2 and 3 labels', () => {
    expect(labelText({ en: ['Folio 1r'] })).toBe('Folio 1r');
    expect(labelText({ none: ['f. 1'] })).toBe('f. 1');
    expect(labelText('Plain')).toBe('Plain');
    expect(labelText([{ '@value': 'A' }, { '@value': 'B' }])).toBe('A B');
    expect(labelText(undefined)).toBe('');
  });
});

const CANVAS = 'https://example.org/iiif/canvas/f1r';
const MANIFEST = 'https://example.org/iiif/manifest.json';

const row = (
  id: string,
  patch: Partial<AnnotationSearchRow> = {},
): AnnotationSearchRow => ({
  id,
  rowId: 1,
  projectId: 7,
  annotationPageId: `${CANVAS}/annotationPage`,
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
      { type: 'TextualBody', value: `text of ${id}` },
      { type: 'TextualBody', purpose: 'tagging', value: 'old' },
    ],
    target: `${CANVAS}#xywh=0,0,10,10`,
    'mmu:version': '2',
  },
  ...patch,
});

const project = {
  id: 7,
  title: 'Seven',
  rights: 'editor',
  tags: ['from-project'],
  userWorkspace: {
    manifests: {
      [MANIFEST]: {
        json: {
          id: MANIFEST,
          label: { en: ['Book of hours'] },
          items: [{ id: CANVAS, label: { en: ['Folio 1r'] } }],
        },
      },
    },
    catalog: [],
    windows: {},
  },
} as unknown as Project;

type Call = { url: string; method: string; body?: any };

const setup = (items: AnnotationSearchRow[]) => {
  clearManifestCache();
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({
        url,
        method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (url.includes('/search/facets')) {
        return Response.json({
          creators: [],
          tags: ['old', 'used'],
          canvases: [],
          models: [],
          batches: [],
          drafts: 0,
          uncertainDrafts: 0,
        });
      }
      if (url.includes('/annotation/search')) {
        return Response.json({
          items,
          total: items.length,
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
        userProjects={[project]}
        setSelectedProjectId={() => undefined}
        handleSetMiradorState={() => undefined}
        showProjects={() => undefined}
      />
    </MemoryRouter>,
  );
  return calls;
};

describe('annotations table', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('names the manifest and the canvas', async () => {
    setup([row('u1')]);
    await screen.findByText('text of u1');
    await waitFor(() =>
      expect(screen.getByTestId('canvas-name').textContent).toBe(
        'Book of hours › Folio 1r',
      ),
    );
  });

  it('opens the project on the annotation itself', async () => {
    setup([row('u2')]);
    await screen.findByText('text of u2');
    fireEvent.click(screen.getByRole('button', { name: 'Seven' }));
    expect(openProject).toHaveBeenCalledWith(
      project,
      project.userWorkspace,
      false,
      CANVAS,
    );
    expect(takePendingAnnotation(7)).toMatchObject({
      id: 'u2',
      canvasId: CANVAS,
    });
  });

  it('adds and removes tags on the selection', async () => {
    const calls = setup([row('u3'), row('u4')]);
    await screen.findByText('text of u4');
    fireEvent.click(screen.getByLabelText('Select this page'));
    fireEvent.click(screen.getByRole('button', { name: 'Tags… (2)' }));
    const dialog = await screen.findByRole('dialog');
    const add = within(dialog).getByLabelText('Tags to add');
    fireEvent.change(add, { target: { value: 'fresh' } });
    fireEvent.keyDown(add, { key: 'Enter' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));

    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(2),
    );
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.body.expectedVersion).toBe('2');
    expect(tagsOfAnnotation(patch.body.content)).toEqual(['old', 'fresh']);
  }, 20000);

  it('removes a tag from the side panel', async () => {
    const calls = setup([row('u5')]);
    const text = await screen.findByText('text of u5');
    fireEvent.click(text.closest('tr')!);
    const editor = await screen.findByTestId('tag-editor');
    const chip = within(editor).getByText('old').closest('.MuiChip-root')!;
    fireEvent.click(chip.querySelector('.MuiChip-deleteIcon')!);
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true),
    );
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.url).toContain('/7/u5');
    expect(tagsOfAnnotation(patch.body.content)).toEqual([]);
  });
});
