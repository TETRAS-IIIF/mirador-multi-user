import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import path from 'node:path';
import request from 'supertest';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { globalValidationPipeOptions } from '../src/config/validation';
import { Annotation } from '../src/BaseEntities/annotation/entities/annotation.entity';
import { AnnotationBatch } from '../src/BaseEntities/annotation/entities/annotation-batch.entity';
import { AnnotationRejection } from '../src/BaseEntities/annotation/entities/annotation-rejection.entity';
import { AnnotationPage } from '../src/BaseEntities/annotation-page/entities/annotation-page.entity';
import { AnnotationService } from '../src/BaseEntities/annotation/annotation.service';
import { RealtimeEventService } from '../src/realtime/realtime-event.service';
import { AnnotationController } from '../src/BaseEntities/annotation/annotation.controller';
import { AnnotationBatchController } from '../src/BaseEntities/annotation/annotation-batch.controller';
import { AnnotationPageController } from '../src/BaseEntities/annotation-page/annotation-page.controller';
import { AnnotationPageService } from '../src/BaseEntities/annotation-page/annotation-page.service';
import { ProjectAccessService } from '../src/project-access/project-access.service';
import { GroupProjectRights } from '../src/enum/rights';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * Annotation rows against a real MariaDB. Needs a throwaway database:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- annotation-rows
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Project rights are mocked; everything else (guard,
 * JWT, controllers, service, SQL) is real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('annotation rows (e2e, real DB)', () => {
  const SECRET = 'e2e-annotation-secret';
  const PROJECT = 1;
  const OTHER_PROJECT = 2;
  /** A project on which nobody has any right. */
  const FOREIGN_PROJECT = 3;
  const EDITOR = 10;
  const READER = 11;
  const OUTSIDER = 12;
  const PAGE = 'https://example.org/iiif/canvas/1/annotationPage';
  const PAGE2 = 'https://example.org/iiif/canvas/2/annotationPage';

  let app: INestApplication;
  let db: DataSource;
  let service: AnnotationService;
  let tokens: Record<number, string>;

  const rights: Record<number, GroupProjectRights | undefined> = {
    [EDITOR]: GroupProjectRights.EDITOR,
    [READER]: GroupProjectRights.READER,
  };

  const anno = (
    id: string,
    text = id,
    canvas = 'https://example.org/iiif/canvas/1',
  ) => ({
    id,
    type: 'Annotation',
    motivation: 'commenting',
    body: [{ type: 'TextualBody', value: text }],
    target: `${canvas}#xywh=0,0,10,10`,
  });

  const http = () => request(app.getHttpServer());
  /**
   * A served page without the `mmu:version` of each annotation, nor the
   * `created` date the backend adds from the row (it changes every run).
   */
  const withoutVersions = (page: any) => ({
    ...page,
    items: page.items.map((item: any) => {
      const copy = { ...item };
      delete copy['mmu:version'];
      delete copy.created;
      return copy;
    }),
  });
  const as = (user: number, req: request.Test, assistant = false) => {
    req.set('Authorization', `Bearer ${tokens[user]}`);
    if (assistant) req.set('x-mmu-client', 'assistant');
    return req;
  };
  const getPage = async (user: number, page = PAGE, drafts = false) => {
    const res = await as(
      user,
      http().get(
        `/annotation-page/${encodeURIComponent(page)}/${PROJECT}${drafts ? '?drafts=true' : ''}`,
      ),
    ).expect(200);
    return res.body[0]?.content;
  };
  const createDraft = (id: string, batchId?: number, page = PAGE) =>
    as(
      EDITOR,
      http()
        .post('/annotation')
        .send({
          projectId: PROJECT,
          annotationPageId: page,
          content: anno(id),
          batchId,
          model: 'claude-opus-5-5',
        }),
      true,
    ).expect(201);

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({}),
        TypeOrmModule.forRoot({
          type: 'mariadb',
          host: process.env.DB_HOST ?? 'db',
          port: Number(process.env.E2E_DB_PORT ?? 3306),
          username: process.env.DB_USER,
          password: process.env.DB_PASS,
          database: DATABASE,
          entities: [path.join(__dirname, '../src/**/*.entity.ts')],
          synchronize: true,
          dropSchema: true,
        }),
        TypeOrmModule.forFeature([
          Annotation,
          AnnotationBatch,
          AnnotationPage,
          AnnotationRejection,
        ]),
      ],
      controllers: [
        AnnotationController,
        AnnotationBatchController,
        AnnotationPageController,
      ],
      providers: [
        // Token revocation is covered by token-revocation.e2e-spec.ts.
        {
          provide: TokenVersionService,
          useValue: { checkToken: async () => {} },
        },
        AnnotationService,
        // Realtime broadcasting is covered by realtime.e2e-spec.ts.
        {
          provide: RealtimeEventService,
          useValue: {
            record: async () => null,
            recordStandalone: async () => null,
            broadcast: () => undefined,
          },
        },
        AnnotationPageService,
        {
          provide: ProjectAccessService,
          useValue: {
            getHighestRightForProject: async (
              userId: number,
              projectId: number,
            ) =>
              rights[userId] && projectId !== FOREIGN_PROJECT
                ? { rights: rights[userId] }
                : null,
            // Search scope: project 1 as above; on project 2 the editor
            // only reads.
            findProjectRights: async (userId: number) => [
              ...(rights[userId]
                ? [{ id: PROJECT, rights: rights[userId] }]
                : []),
              ...(userId === EDITOR
                ? [{ id: OTHER_PROJECT, rights: GroupProjectRights.READER }]
                : []),
            ],
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    db = moduleRef.get(DataSource);
    service = moduleRef.get(AnnotationService);
    for (const id of [PROJECT, OTHER_PROJECT, FOREIGN_PROJECT]) {
      await db
        .getRepository(Project)
        .insert({ id, title: `project ${id}`, ownerId: EDITOR });
    }
    const jwt = moduleRef.get(JwtService);
    tokens = {};
    for (const [id, name] of [
      [EDITOR, 'editor'],
      [READER, 'reader'],
      [OUTSIDER, 'outsider'],
    ] as const) {
      tokens[id] = await jwt.signAsync(
        { sub: id, user: name, isEmailConfirmed: true },
        { secret: SECRET },
      );
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await db.query('DELETE FROM annotation');
    await db.query('DELETE FROM annotation_rejection');
    await db.query('DELETE FROM annotation_batch');
    await db.query('DELETE FROM annotation_page');
  });

  it('splits a legacy page into rows and rebuilds the same page', async () => {
    const legacy = {
      id: PAGE,
      type: 'AnnotationPage',
      items: [anno('a1', 'first'), anno('a2', 'second'), anno('a3', 'third')],
    };
    await db.getRepository(AnnotationPage).save({
      projectId: PROJECT,
      annotationPageId: PAGE,
      content: legacy,
      migratedToRows: false,
    });

    expect(await service.migrateLegacyPages()).toBe(1);
    expect(await db.getRepository(Annotation).count()).toBe(3);
    // Idempotent: nothing left to split.
    expect(await service.migrateLegacyPages()).toBe(0);
    expect(await db.getRepository(Annotation).count()).toBe(3);

    expect(withoutVersions(await getPage(READER))).toEqual(legacy);
    const stored = await db
      .getRepository(AnnotationPage)
      .findOneBy({ annotationPageId: PAGE });
    expect(withoutVersions(stored.content)).toEqual(legacy);
    expect(stored.migratedToRows).toBe(true);
  });

  it('splits a legacy page on first access too', async () => {
    await db.getRepository(AnnotationPage).save({
      projectId: PROJECT,
      annotationPageId: PAGE,
      content: { id: PAGE, type: 'AnnotationPage', items: [anno('old')] },
      migratedToRows: false,
    });
    const page = await getPage(EDITOR);
    expect(page.items.map((i) => i.id)).toEqual(['old']);
  });

  it('keeps both annotations when two writers save on the same canvas at once', async () => {
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        as(
          EDITOR,
          http()
            .post('/annotation')
            .send({
              projectId: PROJECT,
              annotationPageId: PAGE,
              content: anno(`c${i}`),
            }),
        ).expect(201),
      ),
    );
    const page = await getPage(READER);
    expect(page.items.map((i) => i.id).sort()).toEqual(
      Array.from({ length: 8 }, (_, i) => `c${i}`).sort(),
    );
    // The page JSON cache saw every write too.
    const stored = await db
      .getRepository(AnnotationPage)
      .findOneBy({ annotationPageId: PAGE });
    expect(stored.content.items).toHaveLength(8);
  });

  it('per-annotation update and delete leave the other annotations alone', async () => {
    for (const id of ['u1', 'u2']) {
      await as(
        EDITOR,
        http()
          .post('/annotation')
          .send({
            projectId: PROJECT,
            annotationPageId: PAGE,
            content: anno(id),
          }),
      ).expect(201);
    }
    await as(
      EDITOR,
      http()
        .patch(`/annotation/${PROJECT}/u1`)
        .send({ content: anno('u1', 'edited') }),
    ).expect(200);
    await as(EDITOR, http().delete(`/annotation/${PROJECT}/u2`)).expect(200);
    const page = await getPage(READER);
    expect(withoutVersions(page).items).toEqual([anno('u1', 'edited')]);
  });

  it('refuses to overwrite an annotation someone else saved meanwhile (409)', async () => {
    await as(
      EDITOR,
      http()
        .post('/annotation')
        .send({
          projectId: PROJECT,
          annotationPageId: PAGE,
          content: anno('v1'),
        }),
    ).expect(201);
    // Two people open the same annotation: same version.
    const opened = (await getPage(EDITOR)).items.find(
      (i: any) => i.id === 'v1',
    );
    const version = opened['mmu:version'];
    expect(version).toEqual(expect.any(String));

    // The first one saves: accepted, new version.
    await new Promise((r) => setTimeout(r, 20));
    const first = await as(
      EDITOR,
      http()
        .patch(`/annotation/${PROJECT}/v1`)
        .send({ content: anno('v1', 'first'), expectedVersion: version }),
    ).expect(200);
    // The response carries the new version, to keep editing without reloading.
    expect(first.body.content['mmu:version']).not.toBe(version);

    // The second one saves with the version they opened: refused, with the current text.
    const second = await as(
      EDITOR,
      http()
        .patch(`/annotation/${PROJECT}/v1`)
        .send({ content: anno('v1', 'second'), expectedVersion: version }),
    ).expect(409);
    expect(second.body.current.body).toEqual(anno('v1', 'first').body);
    const now = (await getPage(EDITOR)).items.find((i: any) => i.id === 'v1');
    expect(now.body).toEqual(anno('v1', 'first').body);
    expect(now['mmu:version']).not.toBe(version);

    // With the current version, or without any (older clients), it saves.
    await as(
      EDITOR,
      http()
        .patch(`/annotation/${PROJECT}/v1`)
        .send({
          content: anno('v1', 'third'),
          expectedVersion: now['mmu:version'],
        }),
    ).expect(200);
    await as(
      EDITOR,
      http()
        .patch(`/annotation/${PROJECT}/v1`)
        .send({ content: anno('v1', 'fourth') }),
    ).expect(200);

    // Exports carry no mmu: fields.
    const exported = await service.getProjectPages(PROJECT, {
      forExport: true,
    });
    expect(
      exported
        .flatMap((p: any) => p.content.items)
        .some((i: any) => 'mmu:version' in i),
    ).toBe(false);
  });

  it('serves drafts only to editors who ask, never to readers or exports', async () => {
    await as(
      EDITOR,
      http()
        .post('/annotation')
        .send({
          projectId: PROJECT,
          annotationPageId: PAGE,
          content: anno('pub'),
        }),
    ).expect(201);
    const created = await createDraft('d1');
    expect(created.body.status).toBe('draft');
    expect(created.body.origin).toBe('ai');

    expect((await getPage(EDITOR)).items.map((i) => i.id)).toEqual(['pub']);
    const withDrafts = await getPage(EDITOR, PAGE, true);
    expect(withDrafts.items.map((i) => i.id)).toEqual(['pub', 'd1']);
    expect(withDrafts.items[1]['mmu:status']).toBe('draft');
    expect(withDrafts.items[1]['mmu:model']).toBe('claude-opus-5-5');
    expect((await getPage(READER, PAGE, true)).items.map((i) => i.id)).toEqual([
      'pub',
    ]);
    await as(READER, http().get(`/annotation/${PROJECT}/d1`)).expect(404);
    await as(
      READER,
      http().get(`/annotation/count?projectId=${PROJECT}&status=draft`),
    ).expect(403);
    await as(
      OUTSIDER,
      http().get(`/annotation-page/${encodeURIComponent(PAGE)}/${PROJECT}`),
    ).expect(403);

    const exported = await service.getProjectPages(PROJECT, {
      forExport: true,
    });
    expect(exported[0].content.items.map((i) => i.id)).toEqual(['pub']);

    const count = await as(
      EDITOR,
      http().get(`/annotation/count?projectId=${PROJECT}&status=draft`),
    ).expect(200);
    expect(count.body).toEqual({ count: 1 });
  });

  it('the assistant can only write drafts and cannot publish', async () => {
    await createDraft('ai1');
    await as(
      EDITOR,
      http().post(`/annotation/${PROJECT}/ai1/accept`),
      true,
    ).expect(403);
    await as(
      EDITOR,
      http().patch(`/annotation/${PROJECT}/ai1`).send({ status: 'published' }),
      true,
    ).expect(403);
    await as(
      EDITOR,
      http()
        .post('/annotation')
        .send({
          projectId: PROJECT,
          annotationPageId: PAGE,
          content: anno('h1'),
        }),
    ).expect(201);
    await as(EDITOR, http().delete(`/annotation/${PROJECT}/h1`), true).expect(
      403,
    );
    await as(
      EDITOR,
      http()
        .patch(`/annotation/${PROJECT}/h1`)
        .send({ content: anno('h1', 'hijack') }),
      true,
    ).expect(403);
  });

  it('accepting a draft publishes it with W3C provenance', async () => {
    await createDraft('p1');
    const res = await as(
      EDITOR,
      http().post(`/annotation/${PROJECT}/p1/accept`),
    ).expect(201);
    expect(res.body.status).toBe('published');
    expect(res.body.acceptedById).toBe(EDITOR);
    const page = await getPage(READER);
    expect(page.items[0].generator).toEqual({
      type: 'Software',
      name: 'claude-opus-5-5',
    });
    expect(page.items[0].creator).toBe('editor');
    expect(page.items[0].reviewedBy).toEqual({
      type: 'Person',
      name: 'editor',
    });
    expect(page.items[0].modified).toBe(page.items[0].lastReviewed);
    expect(res.body.acceptedBy).toBe('editor');
    expect(page.items[0].modified).toBe(
      new Date(res.body.acceptedAt).toISOString(),
    );
    expect(page.items[0]['mmu:status']).toBeUndefined();
  });

  it("keeps the assistant's creator and generator on accept, and shows the reviewer in search", async () => {
    const creator = { type: 'Person', name: 'Ada' };
    const generator = {
      type: 'Software',
      name: 'MMU assistant (claude-opus-5-5)',
      model: 'claude-opus-5-5',
    };
    await as(
      EDITOR,
      http()
        .post('/annotation')
        .send({
          projectId: PROJECT,
          annotationPageId: PAGE,
          content: { ...anno('p2'), creator, generator },
          model: 'claude-opus-5-5',
        }),
      true,
    ).expect(201);
    // The assistant cannot accept its own draft.
    await as(
      EDITOR,
      http().post(`/annotation/${PROJECT}/p2/accept`),
      true,
    ).expect(403);
    await as(READER, http().post(`/annotation/${PROJECT}/p2/accept`)).expect(
      403,
    );
    await as(EDITOR, http().post(`/annotation/${PROJECT}/p2/accept`)).expect(
      201,
    );
    const [item] = (await getPage(READER)).items;
    expect(item.creator).toEqual(creator);
    expect(item.generator).toEqual(generator);
    expect(item.reviewedBy).toEqual({ type: 'Person', name: 'editor' });
    const found = (
      await as(EDITOR, http().get('/annotation/search')).expect(200)
    ).body.items.find((i: any) => i.id === 'p2');
    expect(found.acceptedBy).toBe('editor');
    expect(found.acceptedAt).toBeTruthy();
    expect(found.content.reviewedBy.name).toBe('editor');
  });

  it('saving a draft from the editor publishes it and marks it edited by a human', async () => {
    await createDraft('e1');
    const res = await as(
      EDITOR,
      http()
        .patch(`/annotation/${PROJECT}/e1`)
        .send({
          content: anno('e1', 'fixed by a person'),
          status: 'published',
        }),
    ).expect(200);
    expect(res.body.status).toBe('published');
    expect(res.body.editedByHuman).toBe(true);
  });

  it('accepts and reverts a batch, keeping annotations a person edited', async () => {
    const batch = await as(
      EDITOR,
      http().post('/annotation-batch').send({
        projectId: PROJECT,
        kind: 'transcribe',
        model: 'claude-haiku-5-5',
      }),
      true,
    ).expect(201);
    const batchId = batch.body.id;
    await createDraft('b1', batchId);
    await createDraft('b2', batchId, PAGE2);
    await createDraft('b3', batchId, PAGE2);
    await createDraft('other');

    // A person edits b2: revert must keep it.
    await as(
      EDITOR,
      http()
        .patch(`/annotation/${PROJECT}/b2`)
        .send({ content: anno('b2', 'checked') }),
    ).expect(200);

    const info = await as(
      EDITOR,
      http().get(`/annotation-batch/${batchId}`),
    ).expect(200);
    expect(info.body.proposedCount).toBe(3);
    expect(info.body.counts).toEqual({
      draft: 3,
      published: 0,
      editedByHuman: 1,
    });

    const accepted = await as(
      EDITOR,
      http().post(`/annotation-batch/${batchId}/accept`),
    ).expect(201);
    expect(accepted.body.accepted).toBe(3);
    expect((await getPage(READER, PAGE2)).items.map((i) => i.id)).toEqual([
      'b2',
      'b3',
    ]);

    // The assistant cannot revert; dryRun only counts.
    await as(
      EDITOR,
      http().post(`/annotation-batch/${batchId}/revert`),
      true,
    ).expect(403);
    const dry = await as(
      EDITOR,
      http().post(`/annotation-batch/${batchId}/revert?dryRun=true`),
    ).expect(201);
    expect(dry.body).toEqual({
      deleted: 0,
      wouldDelete: 2,
      keptHumanEdited: 1,
    });

    const reverted = await as(
      EDITOR,
      http().delete(`/annotation-batch/${batchId}`),
    ).expect(200);
    expect(reverted.body.deleted).toBe(2);
    expect(reverted.body.keptHumanEdited).toBe(1);
    expect(reverted.body.batch.status).toBe('reverted');
    expect((await getPage(READER, PAGE2)).items.map((i) => i.id)).toEqual([
      'b2',
    ]);
    expect((await getPage(READER)).items).toEqual([]);
    // The draft outside the batch is untouched.
    expect((await getPage(EDITOR, PAGE, true)).items.map((i) => i.id)).toEqual([
      'other',
    ]);
  });

  it('bulk-deletes all AI drafts of a project', async () => {
    await createDraft('x1');
    await createDraft('x2', undefined, PAGE2);
    await as(
      EDITOR,
      http()
        .post('/annotation')
        .send({
          projectId: PROJECT,
          annotationPageId: PAGE,
          content: anno('keep'),
        }),
    ).expect(201);
    await as(EDITOR, http().delete(`/annotation?projectId=${PROJECT}`)).expect(
      400,
    );
    const res = await as(
      EDITOR,
      http().delete(`/annotation?projectId=${PROJECT}&origin=ai&status=draft`),
    ).expect(200);
    expect(res.body).toEqual({ deleted: 2 });
    expect((await getPage(EDITOR, PAGE, true)).items.map((i) => i.id)).toEqual([
      'keep',
    ]);
  });

  it('the legacy whole-page POST keeps drafts and other pages intact', async () => {
    await createDraft('draft-kept');
    await as(
      EDITOR,
      http()
        .post('/annotation-page')
        .send({
          projectId: PROJECT,
          annotationPageId: PAGE,
          content: {
            id: PAGE,
            type: 'AnnotationPage',
            items: [anno('l1'), anno('l2')],
          },
        }),
    ).expect(201);
    await as(
      EDITOR,
      http()
        .post('/annotation-page')
        .send({
          projectId: PROJECT,
          annotationPageId: PAGE,
          content: {
            id: PAGE,
            type: 'AnnotationPage',
            items: [anno('l2', 'changed')],
          },
        }),
    ).expect(201);
    const page = await getPage(EDITOR, PAGE, true);
    expect(page.items.map((i) => [i.id, i.body[0].value])).toEqual([
      ['draft-kept', 'draft-kept'],
      ['l2', 'changed'],
    ]);
  });

  it('refuses writes to readers and outsiders', async () => {
    for (const user of [READER, OUTSIDER]) {
      await as(
        user,
        http()
          .post('/annotation')
          .send({
            projectId: PROJECT,
            annotationPageId: PAGE,
            content: anno(`r${user}`),
          }),
      ).expect(403);
    }
    await http().get(`/annotation?projectId=${PROJECT}`).expect(401);
  });

  describe('annotation-page routes: authentication and project rights', () => {
    const pageUrl = `/annotation-page/${encodeURIComponent(PAGE)}/${PROJECT}`;
    const allUrl = (userId: number) =>
      `/annotation-page/all/${PROJECT}/${userId}`;
    const pageBody = (items: any[]) => ({
      projectId: PROJECT,
      annotationPageId: PAGE,
      content: { id: PAGE, type: 'AnnotationPage', items },
    });
    const ids = (pages: any[]) =>
      pages.flatMap((p) => p.content.items.map((i: any) => i.id));

    beforeEach(async () => {
      await as(
        EDITOR,
        http()
          .post('/annotation-page')
          .send(pageBody([anno('seed')])),
      ).expect(201);
    });

    it('answers 401 on every route without a token', async () => {
      await http().get(pageUrl).expect(401);
      await http().get(allUrl(EDITOR)).expect(401);
      await http()
        .post('/annotation-page')
        .send(pageBody([anno('anon')]))
        .expect(401);
      await http().delete(pageUrl).expect(401);
      expect(ids(await service.getProjectPages(PROJECT))).toEqual(['seed']);
    });

    it('answers 401 with a forged token', async () => {
      await http()
        .delete(pageUrl)
        .set('Authorization', 'Bearer not-a-jwt')
        .expect(401);
      expect(ids(await service.getProjectPages(PROJECT))).toEqual(['seed']);
    });

    it('answers 403 on every route to a user without access to the project', async () => {
      await as(OUTSIDER, http().get(pageUrl)).expect(403);
      // The userId in the path is not who the caller is.
      await as(OUTSIDER, http().get(allUrl(EDITOR))).expect(403);
      await as(
        OUTSIDER,
        http()
          .post('/annotation-page')
          .send(pageBody([anno('outsider')])),
      ).expect(403);
      await as(OUTSIDER, http().delete(pageUrl)).expect(403);
      expect(ids(await service.getProjectPages(PROJECT))).toEqual(['seed']);
    });

    it('lets a reader read but answers 403 to its writes', async () => {
      expect(
        ids((await as(READER, http().get(pageUrl)).expect(200)).body),
      ).toEqual(['seed']);
      expect(
        ids((await as(READER, http().get(allUrl(READER))).expect(200)).body),
      ).toEqual(['seed']);
      await as(
        READER,
        http()
          .post('/annotation-page')
          .send(pageBody([anno('reader')])),
      ).expect(403);
      await as(READER, http().delete(pageUrl)).expect(403);
      expect(ids(await service.getProjectPages(PROJECT))).toEqual(['seed']);
    });

    it('refuses a POST whose projectId is missing or not one the user can write', async () => {
      const { projectId, ...noProject } = pageBody([anno('np')]);
      expect(projectId).toBe(PROJECT);
      await as(EDITOR, http().post('/annotation-page').send(noProject)).expect(
        (res) => expect([400, 403]).toContain(res.status),
      );
      // Editing one project gives no right on another one.
      await as(
        EDITOR,
        http()
          .post('/annotation-page')
          .send({ ...pageBody([anno('x')]), projectId: FOREIGN_PROJECT }),
      ).expect(403);
      await as(
        EDITOR,
        http().delete(
          `/annotation-page/${encodeURIComponent(PAGE)}/${FOREIGN_PROJECT}`,
        ),
      ).expect(403);
      await as(
        EDITOR,
        http().get(`/annotation-page/all/${FOREIGN_PROJECT}/${EDITOR}`),
      ).expect(403);
      expect(ids(await service.getProjectPages(FOREIGN_PROJECT))).toEqual([]);
    });

    it('lets an editor read, write and delete', async () => {
      expect(
        ids((await as(EDITOR, http().get(pageUrl)).expect(200)).body),
      ).toEqual(['seed']);
      expect(
        ids((await as(EDITOR, http().get(allUrl(EDITOR))).expect(200)).body),
      ).toEqual(['seed']);
      await as(
        EDITOR,
        http()
          .post('/annotation-page')
          .send(pageBody([anno('seed'), anno('more')])),
      ).expect(201);
      expect(ids(await service.getProjectPages(PROJECT))).toEqual([
        'seed',
        'more',
      ]);
      await as(EDITOR, http().delete(pageUrl)).expect(200);
      expect(ids(await service.getProjectPages(PROJECT))).toEqual([]);
    });
  });

  describe('search across projects (annotations page)', () => {
    const CANVAS1 = 'https://example.org/iiif/canvas/1';
    const CANVAS2 = 'https://example.org/iiif/canvas/2';
    const search = async (user: number, query = '') =>
      (await as(user, http().get(`/annotation/search?${query}`)).expect(200))
        .body;
    const ids = (body: any) => body.items.map((i: any) => i.id).sort();

    const rich = (
      id: string,
      { text = id, tags = [] as string[], creator = 'alice', extra = [] } = {},
    ) => ({
      ...anno(id, `<p>${text}</p>`),
      creator,
      body: [
        { type: 'TextualBody', value: `<p>${text}</p>` },
        ...tags.map((value) => ({
          type: 'TextualBody',
          purpose: 'tagging',
          value,
        })),
        ...extra,
      ],
    });

    const publish = (content: any, page = PAGE, projectId = PROJECT) =>
      service.create(
        { projectId, annotationPageId: page, content },
        { id: EDITOR, name: 'editor' },
      );

    beforeEach(async () => {
      await publish(rich('p1', { text: 'A red boat', tags: ['boat'] }));
      await publish(
        rich('p2', { text: 'Blue sky', tags: ['sky'], creator: 'bob' }),
        PAGE2,
      );
      const batch = await service.createBatch(
        { projectId: PROJECT, kind: 'describe', model: 'claude-opus-5-5' },
        { id: EDITOR, name: 'editor', assistant: true },
      );
      await service.create(
        {
          projectId: PROJECT,
          annotationPageId: PAGE,
          content: rich('d1', {
            text: 'Maybe a red ship',
            extra: [{ purpose: 'assessing', value: 'Uncertain: ship or boat' }],
          }),
          batchId: batch.id,
          model: 'claude-opus-5-5',
        },
        { id: EDITOR, name: 'editor', assistant: true },
      );
      // Project 2: the editor only reads there.
      await publish(
        rich('o1', { text: 'Other red thing' }),
        PAGE,
        OTHER_PROJECT,
      );
      await service.create(
        {
          projectId: OTHER_PROJECT,
          annotationPageId: PAGE,
          content: rich('o-draft'),
          model: 'claude-opus-5-5',
        },
        { id: EDITOR, name: 'editor', assistant: true },
      );
    });

    it('shows drafts only where the user can write', async () => {
      expect(ids(await search(EDITOR))).toEqual(['d1', 'o1', 'p1', 'p2']);
      expect(ids(await search(READER))).toEqual(['p1', 'p2']);
      expect((await search(OUTSIDER)).total).toBe(0);
      expect(ids(await search(EDITOR, 'status=draft'))).toEqual(['d1']);
    });

    it('filters on text, tags, creator, canvas, uncertainty and batch', async () => {
      expect(ids(await search(EDITOR, 'q=red'))).toEqual(['d1', 'o1', 'p1']);
      // d1 says "boat" in its uncertainty note: notes are searched too.
      expect(ids(await search(EDITOR, 'q=RED%20boat'))).toEqual(['d1', 'p1']);
      expect(ids(await search(EDITOR, 'q=red%20sky'))).toEqual([]);
      expect(ids(await search(EDITOR, 'q=%25'))).toEqual([]);
      expect(ids(await search(EDITOR, 'tag=sky&tag=boat'))).toEqual([
        'p1',
        'p2',
      ]);
      expect(ids(await search(EDITOR, 'creator=bob'))).toEqual(['p2']);
      expect(
        ids(await search(EDITOR, `canvas=${encodeURIComponent(CANVAS2)}`)),
      ).toEqual(['p2']);
      expect(ids(await search(EDITOR, 'uncertain=true'))).toEqual(['d1']);
      expect(ids(await search(EDITOR, 'origin=ai'))).toEqual(['d1']);
      expect(ids(await search(EDITOR, `projectId=${OTHER_PROJECT}`))).toEqual([
        'o1',
      ]);
      const [batch] = await service.listBatches(PROJECT);
      expect(ids(await search(EDITOR, `batchId=${batch.id}`))).toEqual(['d1']);
    });

    it('pages and sorts, and serves origin fields', async () => {
      const first = await search(EDITOR, 'pageSize=2&sort=creator&order=asc');
      expect(first.total).toBe(4);
      expect(first.items).toHaveLength(2);
      const second = await search(
        EDITOR,
        'pageSize=2&page=1&sort=creator&order=asc',
      );
      expect(second.items).toHaveLength(2);
      expect(
        [...first.items, ...second.items].map((i: any) => i.id).sort(),
      ).toEqual(['d1', 'o1', 'p1', 'p2']);
      const draft = (await search(EDITOR, 'status=draft')).items[0];
      expect(draft).toMatchObject({
        status: 'draft',
        origin: 'ai',
        model: 'claude-opus-5-5',
        uncertain: true,
        projectId: PROJECT,
      });
      expect(draft.content.created).toBeDefined();
      expect(draft.content['mmu:status']).toBe('draft');
      await as(EDITOR, http().get('/annotation/search?pageSize=999')).expect(
        400,
      );
    });

    it('fills the search fields of older rows without changing versions', async () => {
      await db.query(
        'UPDATE annotation SET searchText = NULL, tags = NULL, creatorName = NULL, searchFieldsVersion = 0',
      );
      const before = await db.query(
        'SELECT annotationId, version, updatedAt FROM annotation ORDER BY id',
      );
      expect((await search(EDITOR, 'q=boat')).total).toBe(0);
      expect(await service.refreshSearchFields(2)).toBe(5);
      const after = await db.query(
        'SELECT annotationId, version, updatedAt FROM annotation ORDER BY id',
      );
      expect(after).toEqual(before);
      expect(ids(await search(EDITOR, 'q=boat'))).toEqual(['d1', 'p1']);
      expect(ids(await search(EDITOR, 'tag=boat'))).toEqual(['p1']);
    });

    it('lists the filter values the user may see', async () => {
      const facets = await (
        await as(EDITOR, http().get('/annotation/search/facets')).expect(200)
      ).body;
      expect(facets).toMatchObject({
        creators: ['alice', 'bob'],
        tags: ['boat', 'sky'],
        canvases: [CANVAS1, CANVAS2],
        models: ['claude-opus-5-5'],
        drafts: 1,
        uncertainDrafts: 1,
      });
      expect(facets.batches).toHaveLength(1);
      const reader = await (
        await as(READER, http().get('/annotation/search/facets')).expect(200)
      ).body;
      expect(reader).toMatchObject({ models: [], drafts: 0, batches: [] });
    });

    describe("the assistant's confidence", () => {
      const confidenceOf = async (id: string) =>
        (
          await db.query(
            'SELECT confidence FROM annotation WHERE annotationId = ?',
            [id],
          )
        )[0]?.confidence ?? null;
      const draftWith = (id: string, confidence?: string) =>
        as(
          EDITOR,
          http()
            .post('/annotation')
            .send({
              projectId: PROJECT,
              annotationPageId: PAGE,
              content: { ...rich(id), ...(confidence ? { confidence } : {}) },
              model: 'claude-opus-5-5',
            }),
          true,
        ).expect(201);
      const order = (body: any) => body.items.map((i: any) => i.id);

      beforeEach(async () => {
        // d1 (from above) has no confidence: not rated.
        await draftWith('c-high', 'high');
        await draftWith('c-low', 'low');
        await draftWith('c-medium', 'medium');
      });

      it('keeps the column in step with the content on create and update', async () => {
        expect(await confidenceOf('c-low')).toBe('low');
        expect(await confidenceOf('d1')).toBeNull();
        // The assistant revises its draft: the column follows.
        await as(
          EDITOR,
          http()
            .patch(`/annotation/${PROJECT}/c-low`)
            .send({ content: { ...rich('c-low'), confidence: 'high' } }),
          true,
        ).expect(200);
        expect(await confidenceOf('c-low')).toBe('high');
        // A person removes it: not rated any more.
        await as(
          EDITOR,
          http()
            .patch(`/annotation/${PROJECT}/c-low`)
            .send({ content: rich('c-low') }),
        ).expect(200);
        expect(await confidenceOf('c-low')).toBeNull();
        // An unknown value is not stored.
        await as(
          EDITOR,
          http()
            .patch(`/annotation/${PROJECT}/c-medium`)
            .send({ content: { ...rich('c-medium'), confidence: 'sure' } }),
          true,
        ).expect(200);
        expect(await confidenceOf('c-medium')).toBeNull();
      });

      it('serves it in search, filters and sorts on it, low first', async () => {
        const drafts = await search(EDITOR, 'status=draft&sort=confidence');
        expect(order(drafts)).toEqual(['c-low', 'c-medium', 'd1', 'c-high']);
        expect(drafts.items.map((i: any) => i.confidence)).toEqual([
          'low',
          'medium',
          null,
          'high',
        ]);
        expect(drafts.items[0].content.confidence).toBe('low');
        expect(
          order(
            await search(EDITOR, 'status=draft&sort=confidence&order=desc'),
          ),
        ).toEqual(['c-high', 'd1', 'c-medium', 'c-low']);
        expect(ids(await search(EDITOR, 'confidence=low,medium'))).toEqual([
          'c-low',
          'c-medium',
        ]);
        expect(ids(await search(EDITOR, 'confidence=high'))).toEqual([
          'c-high',
        ]);
        expect(
          ids(await search(EDITOR, 'status=draft&confidence=unknown')),
        ).toEqual(['d1']);
        expect(
          ids(await search(EDITOR, 'confidence=high&confidence=unknown')),
        ).toEqual(['c-high', 'd1', 'o1', 'p1', 'p2']);
        await as(
          EDITOR,
          http().get('/annotation/search?confidence=sure'),
        ).expect(400);
        const facets = (
          await as(EDITOR, http().get('/annotation/search/facets')).expect(200)
        ).body;
        expect(facets).toMatchObject({
          checkCarefullyDrafts: 2,
          confidentDrafts: 1,
        });
      });

      it('leaves rights unchanged: drafts stay hidden from readers and outsiders', async () => {
        expect((await search(READER, 'confidence=low,medium,high')).total).toBe(
          0,
        );
        expect(
          (await search(OUTSIDER, 'sort=confidence&confidence=high')).total,
        ).toBe(0);
        await http().get('/annotation/search?confidence=high').expect(401);
      });

      it('fills it for older rows on refresh', async () => {
        await db.query(
          'UPDATE annotation SET confidence = NULL, searchFieldsVersion = 0',
        );
        await service.refreshSearchFields();
        expect(await confidenceOf('c-medium')).toBe('medium');
        expect(await confidenceOf('d1')).toBeNull();
      });
    });

    describe('web sources (linking bodies)', () => {
      const source = (url: string, label?: string) => ({
        id: url,
        type: 'Text',
        format: 'text/html',
        purpose: 'linking',
        ...(label ? { label } : {}),
      });
      const sourced = (id: string) =>
        rich(id, {
          text: 'Paris',
          extra: [
            { purpose: 'assessing', value: 'Uncertain: the date' },
            source('https://www.wikidata.org/wiki/Q90', 'Paris - Wikidata'),
            source('https://example.org/notes'),
          ],
        });
      const hasSourcesOf = async (id: string) =>
        Number(
          (
            await db.query(
              'SELECT hasSources FROM annotation WHERE annotationId = ?',
              [id],
            )
          )[0]?.hasSources,
        );

      it('accepts an assistant draft with source bodies (no value) and keeps them', async () => {
        const res = await as(
          EDITOR,
          http()
            .post('/annotation')
            .send({
              projectId: PROJECT,
              annotationPageId: PAGE,
              content: sourced('s1'),
              model: 'claude-opus-5-5',
            }),
          true,
        ).expect(201);
        expect(res.body.status).toBe('draft');
        expect(await hasSourcesOf('s1')).toBe(1);
        const draft = (await search(EDITOR, 'status=draft&hasSources=true'))
          .items[0];
        expect(draft.id).toBe('s1');
        expect(draft.hasSources).toBe(true);
        expect(
          draft.content.body.filter((b: any) => b.purpose === 'linking'),
        ).toEqual([
          source('https://www.wikidata.org/wiki/Q90', 'Paris - Wikidata'),
          source('https://example.org/notes'),
        ]);
        // URLs are not indexed as search text.
        expect((await search(EDITOR, 'q=wikidata')).total).toBe(0);
        // Accepting keeps the sources.
        await as(EDITOR, http().post(`/annotation/${PROJECT}/s1/accept`))
          .send({})
          .expect(201);
        const published = (await search(EDITOR, 'hasSources=true')).items;
        expect(published.map((i: any) => [i.id, i.status])).toEqual([
          ['s1', 'published'],
        ]);
        expect(
          published[0].content.body.filter((b: any) => b.purpose === 'linking'),
        ).toHaveLength(2);
      });

      it('filters on it, follows the content and leaves rights unchanged', async () => {
        await publish(sourced('s2'));
        expect(ids(await search(EDITOR, 'hasSources=true'))).toEqual(['s2']);
        expect(ids(await search(READER, 'hasSources=true'))).toEqual(['s2']);
        expect((await search(OUTSIDER, 'hasSources=true')).total).toBe(0);
        await http().get('/annotation/search?hasSources=true').expect(401);
        // Not a web link: no source.
        await as(
          EDITOR,
          http()
            .patch(`/annotation/${PROJECT}/s2`)
            .send({
              content: rich('s2', {
                extra: [source('javascript:alert(1)')],
              }),
            }),
        ).expect(200);
        expect(await hasSourcesOf('s2')).toBe(0);
        expect((await search(EDITOR, 'hasSources=true')).total).toBe(0);
      });

      it('fills it for older rows on refresh', async () => {
        await publish(sourced('s3'));
        await db.query(
          'UPDATE annotation SET hasSources = 0, searchFieldsVersion = 1',
        );
        await service.refreshSearchFields();
        expect(await hasSourcesOf('s3')).toBe(1);
        expect(await hasSourcesOf('p1')).toBe(0);
      });
    });
  });

  describe("the assistant's version, kept when a person edits", () => {
    const original = (user: number, id: string) =>
      as(
        user,
        http().get(`/annotation/${PROJECT}/${encodeURIComponent(id)}/original`),
      );

    it('keeps it on save-and-accept, once, and hides drafts from readers', async () => {
      await createDraft('e1');
      expect((await original(EDITOR, 'e1').expect(200)).body.original).toBe(
        null,
      );
      await original(READER, 'e1').expect(404);

      const saved = await as(
        EDITOR,
        http()
          .patch(`/annotation/${PROJECT}/e1`)
          .send({ content: anno('e1', 'fixed'), status: 'published' }),
      ).expect(200);
      expect(saved.body).toMatchObject({
        status: 'published',
        editedByHuman: true,
        hasOriginal: true,
      });

      await as(
        EDITOR,
        http()
          .patch(`/annotation/${PROJECT}/e1`)
          .send({ content: anno('e1', 'fixed again') }),
      ).expect(200);
      const res = (await original(READER, 'e1').expect(200)).body;
      expect(res.original.body[0].value).toBe('e1');
      expect(res.current.body[0].value).toBe('fixed again');
    });

    it('keeps it when the page is saved from the editor', async () => {
      await createDraft('e2');
      await as(
        EDITOR,
        http()
          .post('/annotation-page')
          .send({
            projectId: PROJECT,
            annotationPageId: PAGE,
            content: {
              id: PAGE,
              type: 'AnnotationPage',
              items: [anno('e2', 'from the editor')],
            },
          }),
      ).expect(201);
      const res = (await original(EDITOR, 'e2').expect(200)).body;
      expect(res.original.body[0].value).toBe('e2');
      expect(res.current.body[0].value).toBe('from the editor');
    });

    it("keeps nothing for a person's own annotation", async () => {
      await as(
        EDITOR,
        http()
          .post('/annotation')
          .send({
            projectId: PROJECT,
            annotationPageId: PAGE,
            content: anno('h1'),
          }),
      ).expect(201);
      await as(
        EDITOR,
        http()
          .patch(`/annotation/${PROJECT}/h1`)
          .send({ content: anno('h1', 'changed') }),
      ).expect(200);
      expect((await original(EDITOR, 'h1').expect(200)).body.original).toBe(
        null,
      );
    });
  });

  it('lists the runs of writable projects with what became of their drafts', async () => {
    const batch = await service.createBatch(
      { projectId: PROJECT, kind: 'describe', model: 'claude-opus-5-5' },
      { id: EDITOR, name: 'editor', assistant: true },
    );
    for (const id of ['r1', 'r2', 'r3', 'r4']) await createDraft(id, batch.id);
    await as(EDITOR, http().post(`/annotation/${PROJECT}/r1/accept`)).expect(
      201,
    );
    await as(
      EDITOR,
      http()
        .patch(`/annotation/${PROJECT}/r2`)
        .send({ content: anno('r2', 'fixed'), status: 'published' }),
    ).expect(200);
    await as(EDITOR, http().delete(`/annotation/${PROJECT}/r3`)).expect(200);
    // Another project's run, where the editor only reads: not listed.
    await service.createBatch(
      { projectId: OTHER_PROJECT, kind: 'tag', model: 'claude-opus-5-5' },
      { id: EDITOR, name: 'editor', assistant: true },
    );

    const mine = (
      await as(EDITOR, http().get('/annotation-batch/mine')).expect(200)
    ).body;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      id: batch.id,
      kind: 'describe',
      proposedCount: 4,
      counts: { draft: 1, published: 2, editedByHuman: 1, rejected: 1 },
    });
    expect(
      (await as(READER, http().get('/annotation-batch/mine')).expect(200)).body,
    ).toEqual([]);
  });

  it('names a batch at creation and renames it', async () => {
    const created = await as(
      EDITOR,
      http().post('/annotation-batch').send({
        projectId: PROJECT,
        kind: 'chat',
        model: 'claude-opus-5-5',
        title: '  Letters of 1789  ',
      }),
      true,
    ).expect(201);
    const id = created.body.id;
    expect(created.body.title).toBe('Letters of 1789');

    // Without a title: null, as for batches created before the column.
    const untitled = await as(
      EDITOR,
      http().post('/annotation-batch').send({
        projectId: PROJECT,
        kind: 'describe',
        model: 'claude-opus-5-5',
      }),
      true,
    ).expect(201);
    expect(untitled.body.title).toBeNull();

    // The assistant renames it (its runs follow the chat title).
    const renamed = await as(
      EDITOR,
      http().patch(`/annotation-batch/${id}`).send({ title: 'Census' }),
      true,
    ).expect(200);
    expect(renamed.body.title).toBe('Census');
    expect(renamed.body.status).toBe('running');

    // People without write rights on the project cannot rename it.
    for (const user of [READER, OUTSIDER]) {
      await as(
        user,
        http().patch(`/annotation-batch/${id}`).send({ title: 'Mine' }),
      ).expect(403);
    }

    // Too long or not a string: refused.
    await as(
      EDITOR,
      http()
        .patch(`/annotation-batch/${id}`)
        .send({ title: 'x'.repeat(201) }),
    ).expect(400);
    await as(
      EDITOR,
      http().patch(`/annotation-batch/${id}`).send({ title: 42 }),
    ).expect(400);
    await as(
      EDITOR,
      http()
        .post('/annotation-batch')
        .send({
          projectId: PROJECT,
          kind: 'chat',
          model: 'claude-opus-5-5',
          title: 'x'.repeat(201),
        }),
    ).expect(400);

    // Every listing returns the name.
    const one = await as(EDITOR, http().get(`/annotation-batch/${id}`)).expect(
      200,
    );
    expect(one.body.title).toBe('Census');
    const list = await as(
      EDITOR,
      http().get(`/annotation-batch?projectId=${PROJECT}`),
    ).expect(200);
    expect(list.body.map((b) => [b.id, b.title])).toEqual([
      [untitled.body.id, null],
      [id, 'Census'],
    ]);
    const mine = await as(EDITOR, http().get('/annotation-batch/mine')).expect(
      200,
    );
    expect(mine.body.find((b) => b.id === id).title).toBe('Census');

    // A PATCH without title keeps it; an empty or blank one clears it.
    await as(
      EDITOR,
      http().patch(`/annotation-batch/${id}`).send({ outputTokens: 5 }),
    ).expect(200);
    expect((await service.getBatch(id)).title).toBe('Census');
    const cleared = await as(
      EDITOR,
      http().patch(`/annotation-batch/${id}`).send({ title: '   ' }),
    ).expect(200);
    expect(cleared.body.title).toBeNull();
    await as(
      EDITOR,
      http().patch(`/annotation-batch/${id}`).send({ title: 'Census' }),
    ).expect(200);
    await as(
      EDITOR,
      http().patch(`/annotation-batch/${id}`).send({ title: '' }),
    ).expect(200);
    expect((await service.getBatch(id)).title).toBeNull();
  });

  describe('rejecting drafts', () => {
    const rejections = () =>
      db.getRepository(AnnotationRejection).find({ order: { id: 'ASC' } });

    it('records why a person rejected a draft, not the draft', async () => {
      const batch = await service.createBatch(
        { projectId: PROJECT, kind: 'transcribe', model: 'claude-opus-5-5' },
        { id: EDITOR, name: 'editor', assistant: true },
      );
      await createDraft('x1', batch.id);
      const res = await as(
        EDITOR,
        http().delete(
          `/annotation/${PROJECT}/x1?reason=wrong_text&comment=${encodeURIComponent('  misread date  ')}`,
        ),
      ).expect(200);
      expect(res.body).toEqual({ deleted: 1, rejected: true });
      const [row] = await rejections();
      expect(row).toMatchObject({
        projectId: PROJECT,
        annotationId: 'x1',
        batchId: batch.id,
        model: 'claude-opus-5-5',
        kind: 'transcribe',
        reason: 'wrong_text',
        comment: 'misread date',
        rejectedById: EDITOR,
      });
      expect(row).not.toHaveProperty('content');
    });

    it('records a rejection without reason, and nothing for other deletes', async () => {
      await createDraft('x2');
      await as(EDITOR, http().delete(`/annotation/${PROJECT}/x2`)).expect(200);
      await createDraft('x3');
      // The assistant withdrawing its own draft is not a rejection.
      await as(EDITOR, http().delete(`/annotation/${PROJECT}/x3`), true).expect(
        200,
      );
      await as(
        EDITOR,
        http()
          .post('/annotation')
          .send({
            projectId: PROJECT,
            annotationPageId: PAGE,
            content: anno('h9'),
          }),
      ).expect(201);
      const res = await as(
        EDITOR,
        http().delete(`/annotation/${PROJECT}/h9?reason=other`),
      ).expect(200);
      expect(res.body.rejected).toBe(false);
      const rows = await rejections();
      expect(rows.map((r) => [r.annotationId, r.reason])).toEqual([
        ['x2', null],
      ]);
      await createDraft('x4');
      await as(
        EDITOR,
        http().delete(`/annotation/${PROJECT}/x4?reason=bad`),
      ).expect(400);
    });

    it('gives the quality per model', async () => {
      for (const id of ['q1', 'q2', 'q3', 'q4', 'q5']) await createDraft(id);
      await as(EDITOR, http().post(`/annotation/${PROJECT}/q1/accept`)).expect(
        201,
      );
      await as(
        EDITOR,
        http()
          .patch(`/annotation/${PROJECT}/q2`)
          .send({ content: anno('q2', 'fixed'), status: 'published' }),
      ).expect(200);
      await as(
        EDITOR,
        http().delete(`/annotation/${PROJECT}/q3?reason=wrong_region`),
      ).expect(200);
      await as(
        EDITOR,
        http().delete(`/annotation/${PROJECT}/q4?reason=wrong_region`),
      ).expect(200);
      const stats = (
        await as(EDITOR, http().get('/annotation/review-stats')).expect(200)
      ).body;
      expect(stats).toEqual([
        {
          model: 'claude-opus-5-5',
          accepted: 1,
          edited: 1,
          waiting: 1,
          rejected: 2,
          reasons: { wrong_region: 2 },
        },
      ]);
      expect(
        (await as(READER, http().get('/annotation/review-stats')).expect(200))
          .body,
      ).toEqual([]);
    });
  });

  describe('undo and soft delete', () => {
    const publish = (id: string, page = PAGE) =>
      as(
        EDITOR,
        http()
          .post('/annotation')
          .send({
            projectId: PROJECT,
            annotationPageId: page,
            content: anno(id),
          }),
      ).expect(201);
    const review = (
      user: number,
      body: Record<string, any>,
      assistant = false,
    ) =>
      as(
        user,
        http()
          .post('/annotation/review-actions')
          .send({ projectId: PROJECT, ...body }),
        assistant,
      );
    const pageIds = async (user = EDITOR, drafts = false) =>
      ((await getPage(user, PAGE, drafts))?.items ?? []).map((i: any) => i.id);
    const rejections = () =>
      db.getRepository(AnnotationRejection).find({ order: { id: 'ASC' } });

    it('reject → restore brings the draft back and drops the rejection', async () => {
      await createDraft('s1');
      await as(
        EDITOR,
        http().delete(`/annotation/${PROJECT}/s1?reason=wrong_text`),
      ).expect(200);
      expect(await pageIds(EDITOR, true)).toEqual([]);
      await as(EDITOR, http().get(`/annotation/${PROJECT}/s1`)).expect(404);
      // The row is kept, marked deleted.
      const [kept] = await db.query(
        'SELECT deletedAt, deletedById FROM annotation WHERE annotationId = ?',
        ['s1'],
      );
      expect(kept.deletedAt).not.toBeNull();
      expect(kept.deletedById).toBe(EDITOR);
      expect((await rejections()).map((r) => r.annotationId)).toEqual(['s1']);

      const res = await as(
        EDITOR,
        http().post(`/annotation/${PROJECT}/s1/restore`),
      ).expect(200);
      expect(res.body).toMatchObject({ id: 's1', status: 'draft' });
      expect(await pageIds(EDITOR, true)).toEqual(['s1']);
      expect(await rejections()).toEqual([]);
      // Restoring a live annotation changes nothing.
      await as(EDITOR, http().post(`/annotation/${PROJECT}/s1/restore`)).expect(
        200,
      );
      await as(
        EDITOR,
        http().post(`/annotation/${PROJECT}/nothing/restore`),
      ).expect(404);
    });

    it('accept → unaccept sets the draft back, with the version check', async () => {
      await createDraft('s2');
      const accepted = (
        await as(
          EDITOR,
          http().post(`/annotation/${PROJECT}/s2/accept`),
        ).expect(201)
      ).body;
      expect(await pageIds(READER)).toEqual(['s2']);
      const version = accepted.content['mmu:version'];
      await as(
        EDITOR,
        http()
          .post(`/annotation/${PROJECT}/s2/unaccept`)
          .send({ expectedVersion: `${version}0` }),
      ).expect(409);
      // Only a person undoes an accept.
      await as(
        EDITOR,
        http().post(`/annotation/${PROJECT}/s2/unaccept`),
        true,
      ).expect(403);
      const res = await as(
        EDITOR,
        http()
          .post(`/annotation/${PROJECT}/s2/unaccept`)
          .send({ expectedVersion: version }),
      ).expect(200);
      expect(res.body).toMatchObject({
        status: 'draft',
        acceptedById: null,
        acceptedBy: null,
        acceptedAt: null,
      });
      // The reviewer leaves the content with the accept.
      expect(res.body.content.reviewedBy).toBeUndefined();
      expect(res.body.content.lastReviewed).toBeUndefined();
      expect(res.body.content.modified).toBeUndefined();
      expect(accepted.content.reviewedBy).toEqual({
        type: 'Person',
        name: 'editor',
      });
      expect(await pageIds(READER)).toEqual([]);
      expect(await pageIds(EDITOR, true)).toEqual(['s2']);
      // An annotation created as published was never a draft.
      await publish('h1');
      await as(
        EDITOR,
        http().post(`/annotation/${PROJECT}/h1/unaccept`),
      ).expect(400);
    });

    it('leaves deleted annotations out of pages, lists, counts and search', async () => {
      await publish('h1');
      await publish('h2');
      await as(EDITOR, http().delete(`/annotation/${PROJECT}/h1`)).expect(200);
      expect(await pageIds(READER)).toEqual(['h2']);
      const [cache] = await db.query(
        'SELECT content FROM annotation_page WHERE annotationPageId = ?',
        [PAGE],
      );
      const cached =
        typeof cache.content === 'string'
          ? JSON.parse(cache.content)
          : cache.content;
      expect(cached.items.map((i: any) => i.id)).toEqual(['h2']);
      const list = (
        await as(EDITOR, http().get(`/annotation?projectId=${PROJECT}`)).expect(
          200,
        )
      ).body;
      expect(list.map((a: any) => a.id)).toEqual(['h2']);
      expect(
        (
          await as(
            EDITOR,
            http().get(`/annotation/count?projectId=${PROJECT}`),
          ).expect(200)
        ).body,
      ).toEqual({ count: 1 });
      const found = (
        await as(EDITOR, http().get('/annotation/search')).expect(200)
      ).body;
      expect(found.items.map((i: any) => i.id)).toEqual(['h2']);
      expect(found.total).toBe(1);
      // The same id can be used again (Mirador's own undo re-creates it).
      await publish('h1');
      expect((await pageIds(READER)).sort()).toEqual(['h1', 'h2']);
    });

    it('applies one action to many ids, with one result each', async () => {
      await createDraft('b1');
      await createDraft('b2');
      await publish('h1');
      const accepted = (
        await review(EDITOR, {
          action: 'accept',
          ids: ['b1', 'b2', 'nope'],
        }).expect(200)
      ).body.results;
      expect(accepted.map((r: any) => [r.id, r.ok, r.status])).toEqual([
        ['b1', true, undefined],
        ['b2', true, undefined],
        ['nope', false, 404],
      ]);
      expect((await pageIds(READER)).sort()).toEqual(['b1', 'b2', 'h1']);
      expect(accepted[0].annotation).toMatchObject({
        acceptedBy: 'editor',
        content: { reviewedBy: { type: 'Person', name: 'editor' } },
      });

      const undone = (
        await review(EDITOR, {
          action: 'unaccept',
          ids: ['b1', 'b2'],
          expectedVersions: {
            b1: accepted[0].annotation.content['mmu:version'],
            b2: 'stale',
          },
        }).expect(200)
      ).body.results;
      expect(undone.map((r: any) => [r.id, r.ok, r.status])).toEqual([
        ['b1', true, undefined],
        ['b2', false, 409],
      ]);
      expect(undone[0].annotation.content.reviewedBy).toBeUndefined();
      expect(undone[0].annotation.acceptedBy).toBeNull();

      // Reject refuses published annotations; delete takes them.
      const rejected = (
        await review(EDITOR, {
          action: 'reject',
          ids: ['b1', 'h1'],
          reason: 'not_useful',
        }).expect(200)
      ).body.results;
      expect(rejected.map((r: any) => [r.id, r.ok, r.status])).toEqual([
        ['b1', true, undefined],
        ['h1', false, 400],
      ]);
      expect(
        (await rejections()).map((r) => [r.annotationId, r.reason]),
      ).toEqual([['b1', 'not_useful']]);
      await review(EDITOR, { action: 'delete', ids: ['h1', 'b2'] }).expect(200);
      expect(await pageIds(EDITOR, true)).toEqual([]);

      const restored = (
        await review(EDITOR, {
          action: 'restore',
          ids: ['b1', 'h1', 'b2'],
        }).expect(200)
      ).body.results;
      expect(restored.every((r: any) => r.ok)).toBe(true);
      expect((await pageIds(EDITOR, true)).sort()).toEqual(['b1', 'b2', 'h1']);
      expect(await rejections()).toEqual([]);

      // Validation: unknown action, empty list.
      await review(EDITOR, { action: 'burn', ids: ['b1'] }).expect(400);
      await review(EDITOR, { action: 'accept', ids: [] }).expect(400);
      // The assistant can't accept, nor delete published annotations.
      const assistant = (
        await review(
          EDITOR,
          { action: 'delete', ids: ['h1', 'b1'] },
          true,
        ).expect(200)
      ).body.results;
      expect(assistant.map((r: any) => [r.id, r.ok, r.status])).toEqual([
        ['h1', false, 403],
        ['b1', true, undefined],
      ]);
      expect(
        (
          await review(EDITOR, { action: 'accept', ids: ['b2'] }, true).expect(
            200,
          )
        ).body.results[0],
      ).toMatchObject({ ok: false, status: 403 });
    });

    it('needs a token and write rights on the project', async () => {
      await createDraft('s3');
      await as(EDITOR, http().delete(`/annotation/${PROJECT}/s3`)).expect(200);
      const routes = [
        () => http().post(`/annotation/${PROJECT}/s3/restore`),
        () => http().post(`/annotation/${PROJECT}/s3/unaccept`),
        () =>
          http()
            .post('/annotation/review-actions')
            .send({ projectId: PROJECT, action: 'restore', ids: ['s3'] }),
      ];
      for (const route of routes) {
        await route().expect(401);
        await as(READER, route()).expect(403);
        await as(OUTSIDER, route()).expect(403);
      }
      await as(
        EDITOR,
        http()
          .post('/annotation/review-actions')
          .send({ projectId: FOREIGN_PROJECT, action: 'restore', ids: ['s3'] }),
      ).expect(403);
      await as(EDITOR, routes[2]()).expect(200);
      await as(EDITOR, routes[0]()).expect(200);
    });

    it('purges only annotations deleted longer ago than the delay', async () => {
      await publish('old');
      await publish('recent');
      await publish('live');
      await as(EDITOR, http().delete(`/annotation/${PROJECT}/old`)).expect(200);
      await as(EDITOR, http().delete(`/annotation/${PROJECT}/recent`)).expect(
        200,
      );
      await db.query(
        'UPDATE annotation SET deletedAt = NOW() - INTERVAL 40 DAY WHERE annotationId = ?',
        ['old'],
      );
      expect(await service.purgeTrash(30)).toBe(1);
      const left = await db.query(
        'SELECT annotationId FROM annotation ORDER BY annotationId',
      );
      expect(left.map((r: any) => r.annotationId)).toEqual(['live', 'recent']);
      await as(
        EDITOR,
        http().post(`/annotation/${PROJECT}/old/restore`),
      ).expect(404);
    });
  });

  describe('page versions (live refresh)', () => {
    const versionsUrl = (pages: string[], drafts = false) => {
      const params = new URLSearchParams({ projectId: String(PROJECT) });
      pages.forEach((page) => params.append('annotationPageId', page));
      if (drafts) params.set('drafts', 'true');
      return `/annotation/page-versions?${params.toString()}`;
    };
    const versions = async (
      user: number,
      pages = [PAGE, PAGE2],
      drafts = false,
    ) =>
      (await as(user, http().get(versionsUrl(pages, drafts))).expect(200)).body;
    const publish = (id: string, page = PAGE) =>
      as(
        EDITOR,
        http()
          .post('/annotation')
          .send({
            projectId: PROJECT,
            annotationPageId: page,
            content: anno(id),
          }),
      ).expect(201);

    it('refuses no token, outsiders and bad parameters', async () => {
      await http()
        .get(versionsUrl([PAGE]))
        .expect(401);
      await as(OUTSIDER, http().get(versionsUrl([PAGE]))).expect(403);
      await as(
        EDITOR,
        http().get(
          `/annotation/page-versions?projectId=${FOREIGN_PROJECT}&annotationPageId=${encodeURIComponent(PAGE)}`,
        ),
      ).expect(403);
      await as(
        EDITOR,
        http().get('/annotation/page-versions?annotationPageId=x'),
      ).expect(400);
      const many = Array.from({ length: 51 }, (_, i) => `${PAGE}/${i}`);
      await as(EDITOR, http().get(versionsUrl(many))).expect(400);
    });

    it('gives readers and editors a token per page with rows', async () => {
      expect(await versions(READER)).toEqual({});
      await publish('v1');
      const reader = await versions(READER);
      expect(Object.keys(reader)).toEqual([PAGE]);
      expect(typeof reader[PAGE]).toBe('string');
      expect(await versions(EDITOR)).toEqual(reader);
      // Only the pages asked for.
      expect(await versions(READER, [PAGE2])).toEqual({});
    });

    it('changes on create, edit, delete, restore, accept and unaccept only for that page', async () => {
      await publish('v1');
      await publish('w1', PAGE2);
      let before = await versions(EDITOR);
      const step = async (label: string, action: () => Promise<unknown>) => {
        await action();
        const after = await versions(EDITOR);
        expect({ label, changed: after[PAGE] !== before[PAGE] }).toEqual({
          label,
          changed: true,
        });
        expect({ label, other: after[PAGE2] }).toEqual({
          label,
          other: before[PAGE2],
        });
        before = after;
      };
      await step('create', () => publish('v2'));
      await step('edit', () =>
        as(
          EDITOR,
          http()
            .patch(`/annotation/${PROJECT}/v2`)
            .send({ content: anno('v2', 'edited') }),
        ).expect(200),
      );
      await step('delete', () =>
        as(EDITOR, http().delete(`/annotation/${PROJECT}/v2`)).expect(200),
      );
      await step('restore', () =>
        as(EDITOR, http().post(`/annotation/${PROJECT}/v2/restore`)).expect(
          200,
        ),
      );
      await createDraft('d1');
      before = await versions(EDITOR);
      await step('accept', () =>
        as(EDITOR, http().post(`/annotation/${PROJECT}/d1/accept`)).expect(201),
      );
      await step('unaccept', () =>
        as(EDITOR, http().post(`/annotation/${PROJECT}/d1/unaccept`)).expect(
          200,
        ),
      );
    });

    it('counts drafts only for editors who ask for them', async () => {
      await publish('v1');
      const published = await versions(EDITOR, [PAGE]);
      const withDrafts = await versions(EDITOR, [PAGE], true);
      await createDraft('d1');
      // A new draft is invisible without drafts, and to readers.
      expect(await versions(EDITOR, [PAGE])).toEqual(published);
      expect(await versions(READER, [PAGE], true)).toEqual(published);
      expect(await versions(EDITOR, [PAGE], true)).not.toEqual(withDrafts);
    });
  });
});
