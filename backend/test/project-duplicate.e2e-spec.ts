import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { LinkGroupProjectController } from '../src/LinkModules/link-group-project/link-group-project.controller';
import { ProjectAccessService } from '../src/project-access/project-access.service';
import { LinkGroupProjectService } from '../src/LinkModules/link-group-project/link-group-project.service';
import { LinkGroupProject } from '../src/LinkModules/link-group-project/entities/link-group-project.entity';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { Metadata } from '../src/BaseEntities/metadata/entities/metadata.entity';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { ProjectService } from '../src/BaseEntities/project/project.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { PublishPolicyService } from '../src/publish-policy/publish-policy.service';
import { SnapshotService } from '../src/BaseEntities/snapshot/snapshot.service';
import { MetadataService } from '../src/BaseEntities/metadata/metadata.service';
import { ManifestMetadataWriter } from '../src/BaseEntities/metadata/manifest-metadata-writer.service';
import { Annotation } from '../src/BaseEntities/annotation/entities/annotation.entity';
import { AnnotationBatch } from '../src/BaseEntities/annotation/entities/annotation-batch.entity';
import { AnnotationPage } from '../src/BaseEntities/annotation-page/entities/annotation-page.entity';
import { AnnotationRejection } from '../src/BaseEntities/annotation/entities/annotation-rejection.entity';
import { AnnotationService } from '../src/BaseEntities/annotation/annotation.service';
import { RealtimeEventService } from '../src/realtime/realtime-event.service';
import { AnnotationController } from '../src/BaseEntities/annotation/annotation.controller';
import { AnnotationPageController } from '../src/BaseEntities/annotation-page/annotation-page.controller';
import { AnnotationPageService } from '../src/BaseEntities/annotation-page/annotation-page.service';
import { UserGroupTypes } from '../src/enum/user-group-types';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * Duplicating a project copies its annotations, against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- project-duplicate
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Guard, JWT, controllers, services and SQL are real;
 * only services these routes do not use are stubbed.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('project duplication (e2e, real DB)', () => {
  const SECRET = 'e2e-duplicate-secret';
  const PAGE = 'https://example.org/iiif/canvas/1/annotationPage';
  const PAGE2 = 'https://example.org/iiif/canvas/2/annotationPage';

  let app: INestApplication;
  let db: DataSource;
  let annotations: AnnotationService;
  let tokens: Record<string, string>;
  const users: Record<string, User> = {};
  const personal: Record<string, UserGroup> = {};

  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test, assistant = false) => {
    req.set('Authorization', `Bearer ${tokens[name]}`);
    if (assistant) req.set('x-mmu-client', 'assistant');
    return req;
  };

  const anno = (id: string, text: string, canvas: number) => ({
    id,
    type: 'Annotation',
    motivation: 'commenting',
    body: [{ type: 'TextualBody', value: text }],
    target: `https://example.org/iiif/canvas/${canvas}#xywh=0,0,10,10`,
  });

  /** Items of a page as served, drafts included, without per-project fields. */
  const items = async (projectId: number, page: string) => {
    const res = await as(
      'owner',
      http().get(
        `/annotation-page/${encodeURIComponent(page)}/${projectId}?drafts=true`,
      ),
    ).expect(200);
    return (res.body[0]?.content?.items ?? [])
      .map((item: any) => {
        const copy = { ...item };
        delete copy['mmu:version'];
        // The copy has its own batches: checked apart.
        delete copy['mmu:batchId'];
        return copy;
      })
      .sort((a: any, b: any) => a.id.localeCompare(b.id));
  };

  const duplicate = (name: string, projectId: number, query = '') =>
    as(
      name,
      http().post(`/link-group-project/project/duplicate/${projectId}${query}`),
    );

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const stub = { provide: undefined, useValue: {} };
    const moduleRef = await Test.createTestingModule({
      imports: [
        noPlansModule,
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
          LinkGroupProject,
          LinkUserGroup,
          User,
          UserGroup,
          Project,
          Metadata,
          Annotation,
          AnnotationBatch,
          AnnotationPage,
          AnnotationRejection,
        ]),
      ],
      controllers: [
        LinkGroupProjectController,
        AnnotationController,
        AnnotationPageController,
      ],
      providers: [
        // Token revocation is covered by token-revocation.e2e-spec.ts.
        {
          provide: TokenVersionService,
          useValue: {
            checkToken: async () => undefined,
            revoke: async () => 1,
            forget: () => undefined,
          },
        },
        LinkGroupProjectService,
        ProjectAccessService,
        LinkUserGroupService,
        UsersService,
        UserGroupService,
        ProjectService,
        MetadataService,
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
        ...[
          PublishPolicyService,
          SettingsService,
          EmailServerService,
          LinkMetadataFormatGroupService,
          SnapshotService,
          ManifestMetadataWriter,
        ].map((provide) => ({ ...stub, provide })),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    db = moduleRef.get(DataSource);
    annotations = moduleRef.get(AnnotationService);

    const jwt = moduleRef.get(JwtService);
    tokens = {};
    for (const name of ['owner', 'outsider']) {
      const user = await db.getRepository(User).save({
        mail: `${name}@example.org`,
        name,
        password: 'x',
        isEmailConfirmed: true,
      });
      users[name] = user;
      personal[name] = await db.getRepository(UserGroup).save({
        title: name,
        ownerId: user.id,
        type: UserGroupTypes.PERSONAL,
      });
      await db.getRepository(LinkUserGroup).save({
        user,
        user_group: personal[name],
        rights: 'admin' as any,
      });
      tokens[name] = await jwt.signAsync(
        { sub: user.id, isEmailConfirmed: true },
        { secret: SECRET },
      );
    }
  }, 60000);

  afterAll(async () => {
    await app?.close();
  });

  /** A project of the owner with annotations on two canvases. */
  const seedProject = async () => {
    const links = app.get(LinkGroupProjectService);
    const { project } = await links.createProject({
      title: 'Original',
      ownerId: users.owner.id,
      userWorkspace: { windows: {} },
      metadata: {},
    } as any);
    const post = (body: any, assistant = false) =>
      as(
        'owner',
        http()
          .post('/annotation')
          .send({ projectId: project.id, ...body }),
        assistant,
      ).expect(201);

    await post({ annotationPageId: PAGE, content: anno('a1', 'one', 1) });
    await post({ annotationPageId: PAGE, content: anno('a2', 'two', 1) });
    await post({ annotationPageId: PAGE2, content: anno('b1', 'three', 2) });
    const batch = await annotations.createBatch(
      {
        projectId: project.id,
        kind: 'describe',
        model: 'claude-opus-5-5',
      } as any,
      { id: users.owner.id },
    );
    await post(
      {
        annotationPageId: PAGE2,
        content: anno('d1', 'draft', 2),
        batchId: batch.id,
        model: 'claude-opus-5-5',
      },
      true,
    );
    // Deleted: stays in the trash of the original, not copied.
    await post({ annotationPageId: PAGE, content: anno('gone', 'x', 1) });
    await as('owner', http().delete(`/annotation/${project.id}/gone`)).expect(
      200,
    );
    return { project, batchId: batch.id };
  };

  it('deletes the annotations, pages, batches and rejections with the project', async () => {
    const { project, batchId } = await seedProject();
    const { project: other } = await seedProject();
    const tables = [
      'annotation',
      'annotation_page',
      'annotation_batch',
      'annotation_rejection',
      'link_group_project',
    ];
    for (const id of [project.id, other.id]) {
      await db.query(
        'INSERT INTO annotation_rejection (projectId, annotationId, batchId, rejectedById) VALUES (?, ?, ?, ?)',
        [id, 'r1', batchId, users.owner.id],
      );
    }
    const rowsOf = async (id: number) => {
      const counts: Record<string, number> = {};
      for (const table of tables) {
        const column = table === 'link_group_project' ? 'project' : 'projectId';
        const [{ n }] = await db.query(
          `SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`,
          [id],
        );
        counts[table] = Number(n);
      }
      return counts;
    };
    const before = await rowsOf(project.id);
    expect(Object.values(before).every((n) => n > 0)).toBe(true);

    await as(
      'owner',
      http().delete(`/link-group-project/delete/project/${project.id}`),
    ).expect(200);

    expect(Object.values(await rowsOf(project.id))).toEqual([0, 0, 0, 0, 0]);
    expect(await rowsOf(other.id)).toEqual(before);
  });

  it('gives the copy the same annotations on every page, drafts included', async () => {
    const { project } = await seedProject();
    const before1 = await items(project.id, PAGE);
    const before2 = await items(project.id, PAGE2);
    expect(before1.map((i: any) => i.id)).toEqual(['a1', 'a2']);
    expect(before2.map((i: any) => i.id)).toEqual(['b1', 'd1']);

    const res = await duplicate('owner', project.id).expect(201);
    const copyId = res.body.project.id;
    expect(copyId).not.toBe(project.id);

    expect(await items(copyId, PAGE)).toEqual(before1);
    expect(await items(copyId, PAGE2)).toEqual(before2);
    // The original is untouched.
    expect(await items(project.id, PAGE)).toEqual(before1);
    expect(await items(project.id, PAGE2)).toEqual(before2);
    // The trashed annotation stays with the original only.
    expect(
      await db
        .getRepository(Annotation)
        .count({ where: { projectId: copyId }, withDeleted: true }),
    ).toBe(4);
  });

  it('gives the copied drafts their own batch', async () => {
    const { project, batchId } = await seedProject();
    const res = await duplicate('owner', project.id).expect(201);
    const copyId = res.body.project.id;

    const draft = await db
      .getRepository(Annotation)
      .findOneByOrFail({ projectId: copyId, annotationId: 'd1' });
    expect(draft.batchId).not.toBeNull();
    expect(draft.batchId).not.toBe(batchId);
    const batch = await db
      .getRepository(AnnotationBatch)
      .findOneByOrFail({ id: draft.batchId! });
    expect(batch.projectId).toBe(copyId);

    // Reverting the original's batch leaves the copy's draft alone.
    await annotations.revertBatch(batchId, { force: true });
    expect((await items(project.id, PAGE2)).map((i: any) => i.id)).toEqual([
      'b1',
    ]);
    expect((await items(copyId, PAGE2)).map((i: any) => i.id)).toEqual([
      'b1',
      'd1',
    ]);
  });

  it('keeps the two projects independent after the copy', async () => {
    const { project } = await seedProject();
    const res = await duplicate('owner', project.id).expect(201);
    const copyId = res.body.project.id;

    // Edit in the copy, delete in the original.
    await as(
      'owner',
      http()
        .patch(`/annotation/${copyId}/a1`)
        .send({ content: anno('a1', 'changed in the copy', 1) }),
    ).expect(200);
    await as('owner', http().delete(`/annotation/${project.id}/a2`)).expect(
      200,
    );

    const original = await items(project.id, PAGE);
    expect(original.map((i: any) => i.id)).toEqual(['a1']);
    expect(original[0].body[0].value).toBe('one');

    const copy = await items(copyId, PAGE);
    expect(copy.map((i: any) => i.id)).toEqual(['a1', 'a2']);
    expect(copy[0].body[0].value).toBe('changed in the copy');
  });

  it('leaves the annotations out with copyAnnotations=false', async () => {
    const { project } = await seedProject();
    const before = await items(project.id, PAGE);

    const res = await duplicate(
      'owner',
      project.id,
      '?copyAnnotations=false',
    ).expect(201);
    const copyId = res.body.project.id;

    expect(await items(copyId, PAGE)).toEqual([]);
    expect(await items(copyId, PAGE2)).toEqual([]);
    expect(
      await db
        .getRepository(Annotation)
        .count({ where: { projectId: copyId }, withDeleted: true }),
    ).toBe(0);
    // The original keeps its annotations.
    expect(await items(project.id, PAGE)).toEqual(before);
  });

  it('copies the annotations for any other copyAnnotations value', async () => {
    const { project } = await seedProject();
    const before = await items(project.id, PAGE);

    const res = await duplicate(
      'owner',
      project.id,
      '?copyAnnotations=true&copyAnnotations=false',
    ).expect(201);

    expect(await items(res.body.project.id, PAGE)).toEqual(before);
  });

  it('copies a project without annotations', async () => {
    const links = app.get(LinkGroupProjectService);
    const { project } = await links.createProject({
      title: 'Empty',
      ownerId: users.owner.id,
      metadata: {},
    } as any);
    const res = await duplicate('owner', project.id).expect(201);
    expect(await items(res.body.project.id, PAGE)).toEqual([]);
  });

  it('refuses a user without rights on the project, and copies nothing', async () => {
    const { project } = await seedProject();
    const projects = await db.getRepository(Project).count();
    const rows = await db.getRepository(Annotation).count();

    await duplicate('outsider', project.id).expect(403);

    expect(await db.getRepository(Project).count()).toBe(projects);
    expect(await db.getRepository(Annotation).count()).toBe(rows);
  });

  it('refuses a request without a token', async () => {
    const { project } = await seedProject();
    await http()
      .post(`/link-group-project/project/duplicate/${project.id}`)
      .expect(401);
  });
});
