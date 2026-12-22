import { DataSource, Repository } from 'typeorm';
import { AnnotationService } from './annotation.service';
import {
  Annotation,
  AnnotationOrigin,
  AnnotationStatus,
} from './entities/annotation.entity';
import {
  AnnotationBatch,
  AnnotationBatchStatus,
} from './entities/annotation-batch.entity';
import { AnnotationPage } from '../annotation-page/entities/annotation-page.entity';
import { AnnotationRejection } from './entities/annotation-rejection.entity';

const PAGE = 'https://example.org/canvas/1/annotationPage';
const PAGE2 = 'https://example.org/canvas/2/annotationPage';

const content = (id: string, text: string) => ({
  id,
  type: 'Annotation',
  motivation: 'commenting',
  body: [{ type: 'TextualBody', value: text }],
  target: 'https://example.org/canvas/1#xywh=0,0,1,1',
});

describe('AnnotationService.copyProjectAnnotations', () => {
  const created = new Date('2025-01-02T03:04:05Z');
  const pages = [
    { id: 1, projectId: 1, annotationPageId: PAGE, content: { a: 1 } },
    { id: 2, projectId: 1, annotationPageId: PAGE2, content: { b: 2 } },
  ].map((p) => ({ ...p, migratedToRows: true }));
  const rows = [
    {
      id: 10,
      annotationId: 'a1',
      projectId: 1,
      annotationPageId: PAGE,
      content: content('a1', 'hello'),
      status: AnnotationStatus.PUBLISHED,
      origin: AnnotationOrigin.HUMAN,
      batchId: null,
      createdById: 5,
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 11,
      annotationId: 'a2',
      projectId: 1,
      annotationPageId: PAGE2,
      content: content('a2', 'draft'),
      status: AnnotationStatus.DRAFT,
      origin: AnnotationOrigin.AI,
      batchId: 7,
      model: 'm',
      createdById: 5,
      createdAt: created,
      updatedAt: created,
    },
  ];
  const batch = {
    id: 7,
    projectId: 1,
    createdById: 5,
    kind: 'describe',
    model: 'm',
    status: AnnotationBatchStatus.RUNNING,
    proposedCount: 3,
  };

  let inserts: { entity: unknown; values: any[] }[];
  let saved: any[];

  const setup = () => {
    inserts = [];
    saved = [];
    const m = {
      find: jest.fn(async (entity: unknown, opts: any) => {
        expect(opts.where.projectId).toBe(1);
        if (entity === AnnotationPage) return pages;
        if (entity === Annotation) return rows;
        if (entity === AnnotationBatch) return [batch];
        return [];
      }),
      create: jest.fn((_entity: unknown, values: any) => ({ ...values })),
      save: jest.fn(async (values: any) => {
        saved.push(values);
        return { ...values, id: 70 };
      }),
      insert: jest.fn(async (entity: unknown, values: any[]) => {
        inserts.push({ entity, values });
      }),
    };
    const dataSource = {
      transaction: jest.fn(async (fn: (em: unknown) => unknown) => fn(m)),
    } as unknown as DataSource;
    const pagesRepo = {
      count: jest.fn(async () => 0),
    } as unknown as Repository<AnnotationPage>;
    const service = new AnnotationService(
      dataSource,
      {} as Repository<Annotation>,
      pagesRepo,
      {} as Repository<AnnotationBatch>,
      {} as Repository<AnnotationRejection>,
      // No realtime in this unit test: the copy writes no events.
      { record: async () => null, broadcast: () => undefined } as any,
    );
    return { service, m, dataSource };
  };

  it('copies pages, live annotations and their batches to the new project, in one transaction', async () => {
    const { service, dataSource } = setup();

    const result = await service.copyProjectAnnotations(1, 2);

    expect(result).toEqual({ pages: 2, annotations: 2, batches: 1 });
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);

    // The batch gets a new id; a running batch is closed in the copy.
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      projectId: 2,
      kind: 'describe',
      proposedCount: 3,
      status: AnnotationBatchStatus.DONE,
    });
    expect(saved[0].id).toBeUndefined();

    const pageInsert = inserts.find((i) => i.entity === AnnotationPage);
    expect(pageInsert?.values).toEqual([
      {
        projectId: 2,
        annotationPageId: PAGE,
        content: { a: 1 },
        migratedToRows: true,
      },
      {
        projectId: 2,
        annotationPageId: PAGE2,
        content: { b: 2 },
        migratedToRows: true,
      },
    ]);

    const annoInsert = inserts.find((i) => i.entity === Annotation);
    expect(annoInsert?.values).toHaveLength(2);
    const [a1, a2] = annoInsert!.values;
    // Same W3C ids, new project, no primary key carried over.
    expect(a1).toMatchObject({
      annotationId: 'a1',
      projectId: 2,
      annotationPageId: PAGE,
      status: AnnotationStatus.PUBLISHED,
      batchId: null,
      createdById: 5,
      createdAt: created,
    });
    expect(a1.id).toBeUndefined();
    expect(a1.searchText).toContain('hello');
    expect(a2).toMatchObject({
      annotationId: 'a2',
      projectId: 2,
      status: AnnotationStatus.DRAFT,
      origin: AnnotationOrigin.AI,
      batchId: 70,
      model: 'm',
    });
  });

  it('writes nothing when the source project has no annotation', async () => {
    const { service, m } = setup();
    m.find.mockResolvedValue([]);

    const result = await service.copyProjectAnnotations(1, 2);

    expect(result).toEqual({ pages: 0, annotations: 0, batches: 0 });
    expect(m.insert).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
  });

  it('fails as a whole when an insert fails', async () => {
    const { service, m } = setup();
    m.insert.mockRejectedValueOnce(new Error('boom'));

    await expect(service.copyProjectAnnotations(1, 2)).rejects.toThrow('boom');
  });
});
