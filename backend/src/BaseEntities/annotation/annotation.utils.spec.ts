import { Annotation, AnnotationStatus } from './entities/annotation.entity';
import { buildAnnotationPage, withCreatedDate } from './annotation.utils';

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
