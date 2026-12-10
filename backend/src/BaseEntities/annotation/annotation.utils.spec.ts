import { Annotation, AnnotationStatus } from './entities/annotation.entity';
import {
  buildAnnotationPage,
  withAcceptProvenance,
  withCreatedDate,
  withoutAcceptProvenance,
} from './annotation.utils';

const row = (content: any, extra: Partial<Annotation> = {}): Annotation =>
  ({
    id: 1,
    annotationId: content.id,
    projectId: 1,
    annotationPageId: 'canvas/annotationPage',
    content,
    status: AnnotationStatus.PUBLISHED,
    version: 1,
    createdAt: new Date('2026-11-25T12:59:20.111Z'),
    ...extra,
  }) as Annotation;

describe('withCreatedDate', () => {
  it('adds the row creation date when the annotation has none', () => {
    const r = row({ id: 'a1', type: 'Annotation' });
    expect(withCreatedDate(r.content, r).created).toBe(
      '2026-11-25T12:59:20.111Z',
    );
  });

  it('keeps a created date already in the annotation', () => {
    const r = row({ id: 'a1', created: '2020-01-01T00:00:00Z' });
    expect(withCreatedDate(r.content, r).created).toBe('2020-01-01T00:00:00Z');
  });

  it('does not change the stored content', () => {
    const r = row({ id: 'a1' });
    withCreatedDate(r.content, r);
    expect(r.content.created).toBeUndefined();
  });
});

describe('buildAnnotationPage', () => {
  it('serves created on client and export pages', () => {
    const rows = [row({ id: 'a1', type: 'Annotation' })];
    const client = buildAnnotationPage('canvas/annotationPage', rows);
    const exported = buildAnnotationPage('canvas/annotationPage', rows, {
      forExport: true,
    });
    expect(client.items[0].created).toBe('2026-11-25T12:59:20.111Z');
    expect(client.items[0]['mmu:version']).toBe('1');
    expect(exported.items[0]).toEqual({
      id: 'a1',
      type: 'Annotation',
      created: '2026-11-25T12:59:20.111Z',
    });
  });
});

describe('accept provenance', () => {
  const at = new Date('2026-12-07T10:00:00.000Z');
  const draft = {
    id: 'a1',
    type: 'Annotation',
    creator: { type: 'Person', name: 'Ada' },
    generator: {
      type: 'Software',
      name: 'MMU assistant (claude-opus-5-5)',
      model: 'claude-opus-5-5',
    },
    created: '2026-12-06T09:00:00.000Z',
  };

  it('keeps the assistant creator and generator, adds the reviewer', () => {
    const next = withAcceptProvenance(draft, 'claude-opus-5-5', 'Bob', at);
    expect(next).toEqual({
      ...draft,
      modified: '2026-12-07T10:00:00.000Z',
      lastEditor: 'Bob',
      reviewedBy: { type: 'Person', name: 'Bob' },
      lastReviewed: '2026-12-07T10:00:00.000Z',
    });
  });

  it('fills generator and creator of older drafts', () => {
    const next = withAcceptProvenance({ id: 'a2' }, 'm1', 'Bob', at);
    expect(next.generator).toEqual({ type: 'Software', name: 'm1' });
    expect(next.creator).toBe('Bob');
  });

  it("adds no generator nor creator to a person's draft", () => {
    const next = withAcceptProvenance({ id: 'a3' }, null, 'Bob', at, false);
    expect(next.generator).toBeUndefined();
    expect(next.creator).toBeUndefined();
    expect(next.reviewedBy).toEqual({ type: 'Person', name: 'Bob' });
  });

  it('undoing the accept gives back the draft as it was', () => {
    const accepted = withAcceptProvenance(draft, 'claude-opus-5-5', 'Bob', at);
    expect(withoutAcceptProvenance(accepted)).toEqual(draft);
  });

  it('keeps a modified date that is not the accept', () => {
    const next = withoutAcceptProvenance({
      id: 'a4',
      modified: '2026-12-08T00:00:00.000Z',
      lastReviewed: '2026-12-07T10:00:00.000Z',
      reviewedBy: { type: 'Person', name: 'Bob' },
      lastEditor: 'Carol',
    });
    expect(next).toEqual({
      id: 'a4',
      modified: '2026-12-08T00:00:00.000Z',
      lastEditor: 'Carol',
    });
  });
});
