import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AddressInfo } from 'node:net';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { io, Socket as ClientSocket } from 'socket.io-client';
import { globalValidationPipeOptions } from '../src/config/validation';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import {
  Annotation,
  AnnotationOrigin,
  AnnotationStatus,
} from '../src/BaseEntities/annotation/entities/annotation.entity';
import { AnnotationBatch } from '../src/BaseEntities/annotation/entities/annotation-batch.entity';
import { AnnotationPage } from '../src/BaseEntities/annotation-page/entities/annotation-page.entity';
import { AnnotationRejection } from '../src/BaseEntities/annotation/entities/annotation-rejection.entity';
import {
  AnnotationEvent,
  RealtimeEventKind,
  RealtimeEventVisibility,
} from '../src/realtime/entities/annotation-event.entity';
import { AnnotationService } from '../src/BaseEntities/annotation/annotation.service';
import { AnnotationController } from '../src/BaseEntities/annotation/annotation.controller';
import { AnnotationBatchController } from '../src/BaseEntities/annotation/annotation-batch.controller';
import { AnnotationPageController } from '../src/BaseEntities/annotation-page/annotation-page.controller';
import { AnnotationPageService } from '../src/BaseEntities/annotation-page/annotation-page.service';
import { ProjectAccessService } from '../src/project-access/project-access.service';
import { GroupProjectRights } from '../src/enum/rights';
import { TokenVersionModule } from '../src/token-version/token-version.module';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { SubscriptionCheckModule } from '../src/subscription-check/subscription-check.module';
import { RealtimeController } from '../src/realtime/realtime.controller';
import { REALTIME_EVENT_SINK } from '../src/realtime/realtime.contract';
import { RealtimeEventService } from '../src/realtime/realtime-event.service';
import { RealtimeGateway } from '../src/realtime/realtime.gateway';

/**
 * Realtime annotation events against a real MariaDB: socket.io gateway,
 * event log and catch-up endpoint. Needs a throwaway database:
 *
 *   DB_HOST=127.0.0.1 E2E_DB_PORT=3317 DB_USER=mmu DB_PASS=mmu \
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- realtime --runInBand
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Project rights are mocked (mutable, like the
 * annotation-rows suite); everything else (guard, JWT, revocation, gateway,
 * controllers, services, SQL) is real. The re-validation interval is set to
 * 1 second so the revocation and rights-loss tests stay fast.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('realtime events (e2e, real DB)', () => {
  jest.setTimeout(30000);
  const SECRET = 'e2e-realtime-secret';
  const PROJECT = 1;
  /** A project on which nobody has any right. */
  const FOREIGN_PROJECT = 3;
  const EDITOR = 10;
  const READER = 11;
  const OUTSIDER = 12;
  const REVOKED = 13;
  const PAGE = 'https://example.org/iiif/canvas/1/annotationPage';
  const ENV_KEYS = [
    'JWT_SECRET',
    'REALTIME_REVALIDATION_SECONDS',
    'SUBSCRIPTION_CHECK_URL',
  ];
  const saved: Record<string, string | undefined> = {};

  let app: INestApplication;
  let db: DataSource;
  let port: number;
  let tokens: Record<number, string>;
  let sockets: ClientSocket[];

  /** userId -> right on PROJECT; mutable to simulate rights changes. */
  const rights: Record<number, GroupProjectRights | undefined> = {
    [EDITOR]: GroupProjectRights.EDITOR,
    [READER]: GroupProjectRights.READER,
    [REVOKED]: GroupProjectRights.EDITOR,
  };

  const linksMock = {
    getHighestRightForProject: async (userId: number, projectId: number) =>
      rights[userId] && projectId !== FOREIGN_PROJECT
        ? { rights: rights[userId] }
        : null,
    findProjectRights: async (userId: number) =>
      rights[userId] ? [{ id: PROJECT, rights: rights[userId] }] : [],
  };

  const anno = (id: string, text = id) => ({
    id,
    type: 'Annotation',
    motivation: 'commenting',
    body: [{ type: 'TextualBody', value: text }],
    target: 'https://example.org/iiif/canvas/1#xywh=0,0,10,10',
  });

  const http = () => request(app.getHttpServer());
  const as = (user: number, req: request.Test, assistant = false) => {
    req.set('Authorization', `Bearer ${tokens[user]}`);
    if (assistant) req.set('x-mmu-client', 'assistant');
    return req;
  };
  const createAnnotation = (
    user: number,
    id: string,
    options: { assistant?: boolean; batchId?: number; status?: string } = {},
  ) =>
    as(
      user,
      http()
        .post('/annotation')
        .send({
          projectId: PROJECT,
          annotationPageId: PAGE,
          content: anno(id),
          ...(options.batchId !== undefined
            ? { batchId: options.batchId, model: 'test-model' }
            : {}),
          ...(options.status ? { status: options.status } : {}),
        }),
      options.assistant ?? false,
    );

  // ─── Socket helpers ───────────────────────────────────────────────────────

  const connectRaw = (token?: string) => {
    const socket = io(`http://127.0.0.1:${port}`, {
      auth: token ? { token } : {},
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    return socket;
  };

  const connect = async (token: string): Promise<ClientSocket> => {
    const socket = connectRaw(token);
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    return socket;
  };

  const connectError = (token?: string): Promise<Error> =>
    new Promise((resolve) => {
      const socket = connectRaw(token);
      socket.on('connect_error', (error) => resolve(error));
    });

  const collect = (socket: ClientSocket) => {
    const collected = { annotation: [] as any[], batch: [] as any[] };
    socket.on('annotation-event', (event) => collected.annotation.push(event));
    socket.on('batch-event', (event) => collected.batch.push(event));
    return collected;
  };

  const subscribe = (socket: ClientSocket, projectId: any) =>
    new Promise<any>((resolve) =>
      socket.emit('subscribe', { projectId }, resolve),
    );

  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  const waitFor = async (cond: () => boolean, what: string, ms = 5000) => {
    const start = Date.now();
    while (!cond()) {
      if (Date.now() - start > ms) {
        throw new Error(`timed out waiting for ${what}`);
      }
      await sleep(20);
    }
  };

  const logRows = () =>
    db.getRepository(AnnotationEvent).find({ order: { id: 'ASC' } });

  beforeAll(async () => {
    for (const key of ENV_KEYS) saved[key] = process.env[key];
    process.env.JWT_SECRET = SECRET;
    // Fast re-validation for the revocation and rights-loss tests.
    process.env.REALTIME_REVALIDATION_SECONDS = '1';
    delete process.env.SUBSCRIPTION_CHECK_URL;

    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ global: true, secret: SECRET }),
        TypeOrmModule.forRoot({
          type: 'mariadb',
          host: process.env.DB_HOST ?? 'db',
          port: Number(process.env.E2E_DB_PORT ?? 3306),
          username: process.env.DB_USER,
          password: process.env.DB_PASS,
          database: DATABASE,
          entities: [__dirname + '/../src/**/*.entity.ts'],
          synchronize: true,
          dropSchema: true,
        }),
        TypeOrmModule.forFeature([
          Annotation,
          AnnotationPage,
          AnnotationBatch,
          AnnotationRejection,
          AnnotationEvent,
        ]),
        TokenVersionModule,
        SubscriptionCheckModule,
      ],
      controllers: [
        AnnotationController,
        AnnotationBatchController,
        AnnotationPageController,
        RealtimeController,
      ],
      providers: [
        AnnotationService,
        AnnotationPageService,
        RealtimeGateway,
        RealtimeEventService,
        // Same alias as RealtimeModule: the service reaches the gateway
        // through the token, not through a class import.
        { provide: REALTIME_EVENT_SINK, useExisting: RealtimeGateway },
        { provide: ProjectAccessService, useValue: linksMock },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.listen(0, '127.0.0.1');
    port = (app.getHttpServer().address() as AddressInfo).port;
    db = moduleRef.get(DataSource);

    const users = db.getRepository(User);
    for (const [id, name] of [
      [EDITOR, 'editor'],
      [READER, 'reader'],
      [OUTSIDER, 'outsider'],
      [REVOKED, 'revoked'],
    ] as const) {
      await users.save({
        id,
        mail: `${name}@example.org`,
        name,
        password: await bcrypt.hash('password-1234', 4),
        isEmailConfirmed: true,
        preferredLanguage: null,
      } as Partial<User>);
    }

    for (const id of [PROJECT, FOREIGN_PROJECT]) {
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
      [REVOKED, 'revoked'],
    ] as const) {
      tokens[id] = await jwt.signAsync(
        { sub: id, user: name, isEmailConfirmed: true, tv: 0 },
        { secret: SECRET },
      );
    }
  }, 60000);

  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await app?.close();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  beforeEach(async () => {
    sockets = [];
    rights[EDITOR] = GroupProjectRights.EDITOR;
    rights[READER] = GroupProjectRights.READER;
    rights[REVOKED] = GroupProjectRights.EDITOR;
    delete rights[OUTSIDER];
    await db.query('DELETE FROM annotation_event');
    await db.query('DELETE FROM annotation');
    await db.query('DELETE FROM annotation_rejection');
    await db.query('DELETE FROM annotation_batch');
    await db.query('DELETE FROM annotation_page');
  });

  afterEach(() => {
    for (const socket of sockets) socket.close();
  });

  // ─── Handshake auth ───────────────────────────────────────────────────────

  it('refuses connections without a valid token', async () => {
    expect((await connectError()).message).toBe('unauthorized');
    expect((await connectError('not-a-jwt')).message).toBe('unauthorized');
    // Personal access tokens are for the REST API, not for sockets.
    expect((await connectError('mmu_pat_abcdef0123456789')).message).toBe(
      'unauthorized',
    );
  });

  it('refuses to subscribe to a project the user cannot read', async () => {
    const outsider = await connect(tokens[OUTSIDER]);
    expect(await subscribe(outsider, PROJECT)).toEqual({
      ok: false,
      error: 'forbidden',
    });

    const editor = await connect(tokens[EDITOR]);
    expect(await subscribe(editor, FOREIGN_PROJECT)).toEqual({
      ok: false,
      error: 'forbidden',
    });
    expect(await subscribe(editor, 'abc')).toEqual({
      ok: false,
      error: 'a valid projectId is required',
    });
  });

  // ─── Socket broadcast and visibility ─────────────────────────────────────

  it('sends a reader the published human events, never drafts or batches', async () => {
    const reader = await connect(tokens[READER]);
    const collected = collect(reader);
    expect(await subscribe(reader, PROJECT)).toMatchObject({
      ok: true,
      right: GroupProjectRights.READER,
    });

    await createAnnotation(EDITOR, 'https://example.org/anno/a1').expect(201);
    await waitFor(
      () => collected.annotation.length === 1,
      'the created event on the reader socket',
    );
    const event = collected.annotation[0];
    expect(event).toMatchObject({
      v: 1,
      kind: 'annotation',
      projectId: PROJECT,
      annotationPageId: PAGE,
      annotationId: 'https://example.org/anno/a1',
      action: 'created',
      origin: 'human',
      by: { id: EDITOR, name: 'editor' },
    });
    expect(typeof event.id).toBe('number');
    expect(event.status).toBe(AnnotationStatus.PUBLISHED);
    expect(event).not.toHaveProperty('content');

    // A draft and a batch run: invisible to the reader.
    await createAnnotation(EDITOR, 'https://example.org/anno/d1', {
      assistant: true,
    }).expect(201);
    await as(
      EDITOR,
      http()
        .post('/annotation-batch')
        .send({ projectId: PROJECT, kind: 'chat', model: 'test-model' }),
      true,
    ).expect(201);
    await sleep(400);
    expect(collected.annotation).toHaveLength(1);
    expect(collected.batch).toHaveLength(0);
  });

  it('sends a writer the draft and batch events of an assistant run', async () => {
    const editor = await connect(tokens[EDITOR]);
    const editorEvents = collect(editor);
    const reader = await connect(tokens[READER]);
    const readerEvents = collect(reader);
    expect(await subscribe(editor, PROJECT)).toMatchObject({
      ok: true,
      right: GroupProjectRights.EDITOR,
    });
    await subscribe(reader, PROJECT);

    // An assistant run, the way mmu-agents-backend drives it.
    const batchRes = await as(
      EDITOR,
      http()
        .post('/annotation-batch')
        .send({ projectId: PROJECT, kind: 'chat', model: 'test-model' }),
      true,
    ).expect(201);
    const batchId = batchRes.body.id as number;
    await waitFor(
      () => editorEvents.batch.length === 1,
      'the batch created event',
    );
    expect(editorEvents.batch[0]).toMatchObject({
      v: 1,
      kind: 'batch',
      projectId: PROJECT,
      batchId,
      action: 'created',
      status: 'running',
      by: { id: EDITOR, name: 'editor' },
    });

    await createAnnotation(EDITOR, 'https://example.org/anno/d1', {
      assistant: true,
      batchId,
    }).expect(201);
    await createAnnotation(EDITOR, 'https://example.org/anno/d2', {
      assistant: true,
      batchId,
    }).expect(201);
    await waitFor(
      () => editorEvents.annotation.length === 2,
      'the draft events',
    );
    expect(editorEvents.annotation[0]).toMatchObject({
      v: 1,
      action: 'created',
      origin: 'ai',
      batchId,
      model: 'test-model',
      annotationId: 'https://example.org/anno/d1',
    });
    expect(editorEvents.annotation[0].status).toBe(AnnotationStatus.DRAFT);

    await as(
      EDITOR,
      http().patch(`/annotation-batch/${batchId}`).send({ status: 'done' }),
    ).expect(200);
    await waitFor(
      () => editorEvents.batch.length === 2,
      'the batch status event',
    );
    expect(editorEvents.batch[1]).toMatchObject({
      action: 'status-changed',
      status: 'done',
      batchId,
    });

    // The reader connected to the same project saw none of it.
    await sleep(400);
    expect(readerEvents.annotation).toHaveLength(0);
    expect(readerEvents.batch).toHaveLength(0);
  });

  // ─── Connection re-validation ─────────────────────────────────────────────

  it('disconnects a revoked token within the re-validation interval', async () => {
    const socket = await connect(tokens[REVOKED]);
    expect(await subscribe(socket, PROJECT)).toMatchObject({ ok: true });
    let disconnected = false;
    socket.on('disconnect', () => {
      disconnected = true;
    });

    await app.get(TokenVersionService).revoke(REVOKED);

    await waitFor(() => disconnected, 'the disconnect after revocation');
    // The same token is refused on the REST API too.
    await as(REVOKED, http().get('/realtime/events?projectId=1')).expect(401);
  });

  it('drops the room when the read right is lost, without disconnecting', async () => {
    const reader = await connect(tokens[READER]);
    const collected = collect(reader);
    await subscribe(reader, PROJECT);
    await createAnnotation(EDITOR, 'https://example.org/anno/a1').expect(201);
    await waitFor(
      () => collected.annotation.length === 1,
      'the first event before the rights loss',
    );

    rights[READER] = undefined;
    try {
      // Let at least one re-validation tick run (interval: 1 second).
      await sleep(1500);
      await createAnnotation(EDITOR, 'https://example.org/anno/a2').expect(201);
      await sleep(400);
      expect(collected.annotation).toHaveLength(1);
      expect(reader.connected).toBe(true);
    } finally {
      rights[READER] = GroupProjectRights.READER;
    }
  });

  // ─── Catch-up endpoint ────────────────────────────────────────────────────

  it('returns the events after since, tombstones included, filtered per right', async () => {
    await createAnnotation(EDITOR, 'https://example.org/anno/a1').expect(201);
    await createAnnotation(EDITOR, 'https://example.org/anno/a2').expect(201);
    await createAnnotation(EDITOR, 'https://example.org/anno/a3').expect(201);

    const all = await as(
      READER,
      http().get('/realtime/events?projectId=1'),
    ).expect(200);
    expect(all.body.next).toBeNull();
    expect(all.body.events.map((e: any) => e.action)).toEqual([
      'created',
      'created',
      'created',
    ]);
    const ids = all.body.events.map((e: any) => e.id);
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);

    // The cursor returns exactly the later events.
    const later = await as(
      READER,
      http().get(`/realtime/events?projectId=1&since=${ids[0]}`),
    ).expect(200);
    expect(later.body.events.map((e: any) => e.id)).toEqual([ids[1], ids[2]]);

    // A deletion leaves a tombstone without content, visible to readers.
    await as(
      EDITOR,
      http().delete(
        `/annotation/${PROJECT}/${encodeURIComponent('https://example.org/anno/a2')}`,
      ),
    ).expect(200);
    const withDelete = await as(
      READER,
      http().get('/realtime/events?projectId=1'),
    ).expect(200);
    const tombstone = withDelete.body.events[3];
    expect(tombstone).toMatchObject({
      action: 'deleted',
      annotationId: 'https://example.org/anno/a2',
    });
    expect(tombstone).not.toHaveProperty('content');

    // Draft and batch events stay invisible to readers, also in catch-up.
    const batchRes = await as(
      EDITOR,
      http()
        .post('/annotation-batch')
        .send({ projectId: PROJECT, kind: 'chat', model: 'test-model' }),
      true,
    ).expect(201);
    await createAnnotation(EDITOR, 'https://example.org/anno/d1', {
      assistant: true,
      batchId: batchRes.body.id,
    }).expect(201);

    const readerView = await as(
      READER,
      http().get('/realtime/events?projectId=1'),
    ).expect(200);
    expect(readerView.body.events).toHaveLength(4);
    const writerView = await as(
      EDITOR,
      http().get('/realtime/events?projectId=1'),
    ).expect(200);
    const kinds = writerView.body.events.map((e: any) => e.kind);
    expect(kinds).toContain('batch');
    expect(
      writerView.body.events.some(
        (e: any) => e.annotationId === 'https://example.org/anno/d1',
      ),
    ).toBe(true);
  });

  it('paginates the catch-up with a next cursor', async () => {
    const repo = db.getRepository(AnnotationEvent);
    const rows = Array.from({ length: 505 }, (_, i) => ({
      projectId: PROJECT,
      kind: RealtimeEventKind.ANNOTATION,
      visibility: RealtimeEventVisibility.ALL,
      annotationPageId: PAGE,
      annotationId: `https://example.org/anno/bulk-${i}`,
      batchId: null,
      action: 'created',
      origin: AnnotationOrigin.HUMAN,
      byId: EDITOR,
      byName: 'editor',
      payload: {
        v: 1,
        kind: 'annotation',
        projectId: PROJECT,
        annotationPageId: PAGE,
        annotationId: `https://example.org/anno/bulk-${i}`,
        action: 'created',
        version: '1',
        origin: 'human',
        batchId: null,
        model: null,
        by: { id: EDITOR, name: 'editor' },
      },
    }));
    await repo.insert(rows as any);

    const first = await as(
      READER,
      http().get('/realtime/events?projectId=1'),
    ).expect(200);
    expect(first.body.events).toHaveLength(500);
    expect(first.body.next).toBe(first.body.events[499].id);

    const second = await as(
      READER,
      http().get(`/realtime/events?projectId=1&since=${first.body.next}`),
    ).expect(200);
    expect(second.body.events).toHaveLength(5);
    expect(second.body.next).toBeNull();
  });

  it('requires auth and read rights on the catch-up endpoint', async () => {
    await http().get('/realtime/events?projectId=1').expect(401);
    await as(OUTSIDER, http().get('/realtime/events?projectId=1')).expect(403);
    await as(EDITOR, http().get('/realtime/events?projectId=abc')).expect(400);
    await as(
      EDITOR,
      http().get('/realtime/events?projectId=1&since=-1'),
    ).expect(400);
  });

  // ─── Event log ────────────────────────────────────────────────────────────

  it('writes one log row per annotation change, in the same transaction', async () => {
    await createAnnotation(EDITOR, 'https://example.org/anno/a1').expect(201);
    let rows = await logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      projectId: PROJECT,
      kind: RealtimeEventKind.ANNOTATION,
      visibility: RealtimeEventVisibility.ALL,
      annotationId: 'https://example.org/anno/a1',
      action: 'created',
      origin: AnnotationOrigin.HUMAN,
      byId: EDITOR,
      byName: 'editor',
    });
    expect(rows[0].payload).toMatchObject({ v: 1, action: 'created' });
    expect(rows[0].payload).not.toHaveProperty('content');

    // An update that changes nothing emits no event.
    await as(
      EDITOR,
      http()
        .patch(
          `/annotation/${PROJECT}/${encodeURIComponent('https://example.org/anno/a1')}`,
        )
        .send({ content: anno('https://example.org/anno/a1') }),
    ).expect(200);
    expect(await logRows()).toHaveLength(1);

    await as(
      EDITOR,
      http()
        .patch(
          `/annotation/${PROJECT}/${encodeURIComponent('https://example.org/anno/a1')}`,
        )
        .send({ content: anno('https://example.org/anno/a1', 'changed') }),
    ).expect(200);
    rows = await logRows();
    expect(rows).toHaveLength(2);
    expect(rows[1].action).toBe('updated');

    // A refused change (duplicate id of a live annotation) logs nothing.
    await createAnnotation(EDITOR, 'https://example.org/anno/a1').expect(409);
    expect(await logRows()).toHaveLength(2);

    // A draft, then its accept: writers-only, then visible to all.
    await createAnnotation(EDITOR, 'https://example.org/anno/d1', {
      assistant: true,
    }).expect(201);
    await as(
      EDITOR,
      http().post(
        `/annotation/${PROJECT}/${encodeURIComponent('https://example.org/anno/d1')}/accept`,
      ),
    ).expect(201);
    rows = await logRows();
    expect(rows).toHaveLength(4);
    expect(rows[2]).toMatchObject({
      action: 'created',
      visibility: RealtimeEventVisibility.WRITERS,
      origin: AnnotationOrigin.AI,
    });
    expect(rows[3]).toMatchObject({
      action: 'accepted',
      visibility: RealtimeEventVisibility.ALL,
      annotationId: 'https://example.org/anno/d1',
    });
    expect(rows[3].payload).toMatchObject({
      status: AnnotationStatus.PUBLISHED,
    });

    // The delete leaves a tombstone without content.
    await as(
      EDITOR,
      http().delete(
        `/annotation/${PROJECT}/${encodeURIComponent('https://example.org/anno/a1')}`,
      ),
    ).expect(200);
    rows = await logRows();
    expect(rows).toHaveLength(5);
    expect(rows[4]).toMatchObject({
      action: 'deleted',
      annotationId: 'https://example.org/anno/a1',
      visibility: RealtimeEventVisibility.ALL,
    });
    expect(rows[4].payload).not.toHaveProperty('content');
  });

  it('logs the batch lifecycle and the tombstones of a revert', async () => {
    const batchRes = await as(
      EDITOR,
      http()
        .post('/annotation-batch')
        .send({ projectId: PROJECT, kind: 'chat', model: 'test-model' }),
      true,
    ).expect(201);
    const batchId = batchRes.body.id as number;
    let rows = await logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: RealtimeEventKind.BATCH,
      visibility: RealtimeEventVisibility.WRITERS,
      batchId,
      action: 'created',
      origin: AnnotationOrigin.AI,
      byId: EDITOR,
    });
    expect(rows[0].payload).toMatchObject({ status: 'running' });

    await createAnnotation(EDITOR, 'https://example.org/anno/d1', {
      assistant: true,
      batchId,
    }).expect(201);

    // A title change without a status change emits no batch event.
    await as(
      EDITOR,
      http().patch(`/annotation-batch/${batchId}`).send({ title: 'run 1' }),
    ).expect(200);
    expect(await logRows()).toHaveLength(2);

    await as(
      EDITOR,
      http().patch(`/annotation-batch/${batchId}`).send({ status: 'done' }),
    ).expect(200);
    rows = await logRows();
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({
      kind: RealtimeEventKind.BATCH,
      action: 'status-changed',
    });
    expect(rows[2].payload).toMatchObject({ status: 'done' });

    // Accepting the batch accepts its drafts and logs both levels.
    await as(EDITOR, http().post(`/annotation-batch/${batchId}/accept`)).expect(
      201,
    );
    rows = await logRows();
    expect(rows.map((r) => r.action)).toEqual([
      'created',
      'created',
      'status-changed',
      'accepted',
      'accepted',
    ]);
    const batchAccepted = rows[4];
    expect(batchAccepted.kind).toBe(RealtimeEventKind.BATCH);
    expect(batchAccepted.payload.counts).toMatchObject({ published: 1 });

    // Reverting another batch tombstones its drafts and logs the revert.
    const batch2 = await as(
      EDITOR,
      http()
        .post('/annotation-batch')
        .send({ projectId: PROJECT, kind: 'tag', model: 'test-model' }),
      true,
    ).expect(201);
    await createAnnotation(EDITOR, 'https://example.org/anno/d2', {
      assistant: true,
      batchId: batch2.body.id,
    }).expect(201);
    const before = (await logRows()).length;
    await as(
      EDITOR,
      http().post(`/annotation-batch/${batch2.body.id}/revert`),
    ).expect(201);
    rows = await logRows();
    expect(rows.length).toBe(before + 2);
    const lastTwo = rows.slice(-2);
    expect(lastTwo.map((r) => r.action)).toEqual(['deleted', 'reverted']);
    expect(lastTwo[0]).toMatchObject({
      kind: RealtimeEventKind.ANNOTATION,
      annotationId: 'https://example.org/anno/d2',
      visibility: RealtimeEventVisibility.WRITERS,
    });
    expect(lastTwo[1]).toMatchObject({
      kind: RealtimeEventKind.BATCH,
      batchId: batch2.body.id,
    });
    expect(lastTwo[1].payload).toMatchObject({ status: 'reverted' });
  });

  it('logs the page write and the page delete with its tombstones', async () => {
    const page = (items: any[]) => ({
      projectId: PROJECT,
      annotationPageId: PAGE,
      content: { id: PAGE, type: 'AnnotationPage', items },
    });
    await as(
      EDITOR,
      http()
        .post('/annotation-page')
        .send(
          page([
            anno('https://example.org/anno/p1'),
            anno('https://example.org/anno/p2'),
          ]),
        ),
    ).expect(201);
    let rows = await logRows();
    expect(rows.map((r) => r.action)).toEqual(['created', 'created']);

    // A second write: one update, one creation, one stale delete.
    await as(
      EDITOR,
      http()
        .post('/annotation-page')
        .send(
          page([
            anno('https://example.org/anno/p1', 'changed'),
            anno('https://example.org/anno/p3'),
          ]),
        ),
    ).expect(201);
    rows = await logRows();
    expect(rows.map((r) => r.action)).toEqual([
      'created',
      'created',
      'updated',
      'created',
      'deleted',
    ]);
    expect(rows[4]).toMatchObject({
      annotationId: 'https://example.org/anno/p2',
      action: 'deleted',
    });

    // Deleting the page tombstones its live rows (p2 was already tombstoned).
    await as(
      EDITOR,
      http().delete(`/annotation-page/${encodeURIComponent(PAGE)}/${PROJECT}`),
    ).expect(200);
    rows = await logRows();
    expect(rows.map((r) => r.action)).toEqual([
      'created',
      'created',
      'updated',
      'created',
      'deleted',
      'deleted',
      'deleted',
    ]);
    expect(
      rows
        .slice(-2)
        .map((r) => r.annotationId)
        .sort(),
    ).toEqual(['https://example.org/anno/p1', 'https://example.org/anno/p3']);
  });

  it('answers the last event id on subscribe, as the catch-up cursor', async () => {
    const editor = await connect(tokens[EDITOR]);
    expect(await subscribe(editor, PROJECT)).toMatchObject({ lastEventId: 0 });
    await createAnnotation(EDITOR, 'https://example.org/anno/a1').expect(201);
    await createAnnotation(EDITOR, 'https://example.org/anno/d1', {
      assistant: true,
    }).expect(201);
    const [published, draft] = await logRows();
    expect(await subscribe(editor, PROJECT)).toMatchObject({
      lastEventId: draft.id,
    });
    // The draft's event stays unknown to a reader.
    const reader = await connect(tokens[READER]);
    expect(await subscribe(reader, PROJECT)).toMatchObject({
      lastEventId: published.id,
    });
  });

  it('broadcasts nothing from an attempt rolled back by a deadlock', async () => {
    const service = app.get(AnnotationService) as any;
    const collected = collect(await connect(tokens[EDITOR]));
    await subscribe(sockets[0], PROJECT);
    const runLocked = service.runLocked.bind(service);
    const spy = jest
      .spyOn(service, 'runLocked')
      .mockImplementationOnce(async (...args: unknown[]) => {
        await runLocked(...args);
        throw Object.assign(new Error('deadlock'), {
          code: 'ER_LOCK_DEADLOCK',
        });
      });
    await createAnnotation(EDITOR, 'https://example.org/anno/a1').expect(201);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
    await waitFor(() => collected.annotation.length > 0, 'the created event');
    await sleep(100);
    expect(collected.annotation.map((e) => e.id)).toEqual(
      (await logRows()).map((r) => r.id),
    );
  });

  it('broadcasts the pages a bulk delete saved before one failed', async () => {
    const service = app.get(AnnotationService) as any;
    const other = 'https://example.org/iiif/canvas/2/annotationPage';
    await createAnnotation(EDITOR, 'https://example.org/anno/a1').expect(201);
    await service.replacePage(
      PROJECT,
      other,
      {
        id: other,
        type: 'AnnotationPage',
        items: [anno('https://example.org/anno/b1')],
      },
      { id: EDITOR, name: 'editor' },
    );
    const collected = collect(await connect(tokens[EDITOR]));
    await subscribe(sockets[0], PROJECT);
    const runLocked = service.runLocked.bind(service);
    const spy = jest
      .spyOn(service, 'runLocked')
      .mockImplementationOnce(runLocked)
      .mockRejectedValueOnce(new Error('page failed'));
    await expect(
      service.bulkDelete(
        { projectId: PROJECT, status: AnnotationStatus.PUBLISHED },
        { id: EDITOR, name: 'editor' },
      ),
    ).rejects.toThrow('page failed');
    spy.mockRestore();
    await waitFor(() => collected.annotation.length === 1, 'the first page');
    expect(collected.annotation[0].action).toBe('deleted');
  });

  it('deletes the log with its project', async () => {
    const project = 2;
    const projects = db.getRepository(Project);
    await projects.insert({ id: project, title: 'gone', ownerId: EDITOR });
    const events = db.getRepository(AnnotationEvent);
    await events.save({
      projectId: project,
      kind: RealtimeEventKind.ANNOTATION,
      action: 'created',
      origin: AnnotationOrigin.HUMAN,
      byId: EDITOR,
    });
    await projects.delete(project);
    expect(await events.countBy({ projectId: project })).toBe(0);
  });
});
