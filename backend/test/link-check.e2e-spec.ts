// Created manifests are read from the upload folder: point it at a
// temporary one (constants are fixed when the module loads).
jest.mock('../src/utils/constants', () => {
  const actual = jest.requireActual('../src/utils/constants');
  const os = jest.requireActual('os');
  const p = jest.requireActual('path');
  const fs = jest.requireActual('fs');
  return {
    ...actual,
    UPLOAD_FOLDER: fs.mkdtempSync(p.join(os.tmpdir(), 'mmu-link-check-')),
  };
});
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({
  isHtmlFile: () => false,
  postTreatmentOfHtmlFile: async () => undefined,
}));

import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import request from 'supertest';
import { UPLOAD_FOLDER } from '../src/utils/constants';
import { LinkManifestGroupService } from '../src/LinkModules/link-manifest-group/link-manifest-group.service';
import { LinkManifestGroup } from '../src/LinkModules/link-manifest-group/entities/link-manifest-group.entity';
import { LinkMediaGroupService } from '../src/LinkModules/link-media-group/link-media-group.service';
import { LinkMediaGroup } from '../src/LinkModules/link-media-group/entities/link-media-group.entity';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { Manifest } from '../src/BaseEntities/manifest/entities/manifest.entity';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { MediaService } from '../src/BaseEntities/media/media.service';
import { ManifestService } from '../src/BaseEntities/manifest/manifest.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { EmailServerService } from '../src/utils/email/email.service';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { PublishPolicyService } from '../src/publish-policy/publish-policy.service';
import { SnapshotService } from '../src/BaseEntities/snapshot/snapshot.service';
import { AnnotationPageService } from '../src/BaseEntities/annotation-page/annotation-page.service';
import { MetadataService } from '../src/BaseEntities/metadata/metadata.service';
import { ProjectService } from '../src/BaseEntities/project/project.service';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { UserGroupTypes } from '../src/enum/user-group-types';
import { manifestOrigin, mediaOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';
// After the link modules: importing it first breaks their circular imports.
import { LinkCheckController } from '../src/link-check/link-check.controller';
import { LinkCheckService } from '../src/link-check/link-check.service';
import { LinkCheck } from '../src/link-check/entities/link-check.entity';
import { LinkResource, LinkStatus } from '../src/link-check/link-check.types';
import { linkCheckConfig } from '../src/link-check/link-check.config';
import { SafeFetchResponse } from '../src/utils/safe-fetch/safe-fetch';

/**
 * Broken link check against a real MariaDB: daily runs, mails, routes and
 * rights. The remote servers and the mailer are fakes.
 *
 *   DB_HOST=127.0.0.1 E2E_DB_PORT=3447 DB_USER=mmu DB_PASS=mmu \
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- link-check --runInBand
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

const FRONT = 'https://mmu.example.org';
const MANIFEST_URL = 'https://remote.example.org/manifest.json';
const IMAGE_URL = 'https://remote.example.org/ok.jpg';
const GONE_IMAGE_URL = 'https://remote.example.org/gone.jpg';

function answer(
  status: number,
  body: unknown = '',
  headers: Record<string, string> = {},
): SafeFetchResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    url: 'https://remote.example.org/',
    headers: new Headers(headers),
    body: Buffer.from(text),
    text: () => text,
    json: () => JSON.parse(text),
  };
}

describeDb('link check (e2e, real DB)', () => {
  const SECRET = 'e2e-link-check-secret';
  const previousEnv = { ...process.env };
  let app: INestApplication;
  let db: DataSource;
  let service: LinkCheckService;
  const sendMail = jest.fn<Promise<void>, [Record<string, string>]>(
    async () => undefined,
  );
  const tokens: Record<string, string> = {};
  const users: Record<string, User> = {};
  let linkedManifest: Manifest;
  let createdManifest: Manifest;
  let okImage: Media;
  let goneImage: Media;
  /** What each remote URL answers. */
  let remote: Record<string, () => SafeFetchResponse>;

  const http = () => request(app.getHttpServer());
  const as = (name: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[name]}`);
  const config = () => ({
    ...linkCheckConfig({
      LINK_CHECK_ENABLED: 'true',
      FRONTEND_URL: FRONT,
    } as NodeJS.ProcessEnv),
    backoffMs: [0, 0],
  });
  const row = (type: LinkResource, id: number) =>
    db
      .getRepository(LinkCheck)
      .findOne({ where: { resourceType: type, resourceId: id } });

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    process.env.SMTP_DOMAIN = 'smtp.example.org';
    process.env.FRONTEND_URL = FRONT;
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
          LinkCheck,
          LinkManifestGroup,
          LinkMediaGroup,
          LinkUserGroup,
          User,
          UserGroup,
          Media,
          Manifest,
        ]),
      ],
      controllers: [LinkCheckController],
      providers: [
        {
          provide: TokenVersionService,
          useValue: {
            checkToken: async () => undefined,
            revoke: async () => 1,
            forget: () => undefined,
          },
        },
        {
          provide: SettingsService,
          useValue: {
            isAdmin: async (id: number) => Number(id) === users.admin?.id,
          },
        },
        { provide: EmailServerService, useValue: { sendMail } },
        LinkCheckService,
        LinkManifestGroupService,
        LinkMediaGroupService,
        LinkUserGroupService,
        UsersService,
        UserGroupService,
        MediaService,
        ManifestService,
        ...[
          PublishPolicyService,
          LinkMetadataFormatGroupService,
          SnapshotService,
          AnnotationPageService,
          MetadataService,
          ProjectService,
        ].map((provide) => ({ ...stub, provide })),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();
    db = moduleRef.get(DataSource);
    service = moduleRef.get(LinkCheckService);
    service.sleep = async () => undefined;
    service.fetcher = async (url) => {
      const reply = remote[url];
      if (!reply) throw new Error(`unexpected fetch ${url}`);
      return reply();
    };

    const jwt = moduleRef.get(JwtService);
    const personal: Record<string, UserGroup> = {};
    for (const name of ['owner', 'reader', 'outsider', 'admin']) {
      users[name] = await db.getRepository(User).save({
        mail: `${name}@example.org`,
        name,
        password: 'x',
        isEmailConfirmed: true,
      });
      personal[name] = await db.getRepository(UserGroup).save({
        title: name,
        ownerId: users[name].id,
        type: UserGroupTypes.PERSONAL,
      });
      await db.getRepository(LinkUserGroup).save({
        user: users[name],
        user_group: personal[name],
        rights: 'admin' as any,
      });
      tokens[name] = await jwt.signAsync(
        { sub: users[name].id, isEmailConfirmed: true },
        { secret: SECRET },
      );
    }

    const owner = users.owner.id;
    linkedManifest = await db.getRepository(Manifest).save({
      title: 'Linked codex',
      description: '',
      idCreator: owner,
      origin: manifestOrigin.LINK,
      url: MANIFEST_URL,
    });
    okImage = await db.getRepository(Media).save({
      title: 'Fine image',
      description: '',
      idCreator: owner,
      origin: mediaOrigin.LINK,
      mediaTypes: mediaTypes.IMAGE,
      url: IMAGE_URL,
    });
    goneImage = await db.getRepository(Media).save({
      title: 'Gone image',
      description: '',
      idCreator: owner,
      origin: mediaOrigin.LINK,
      mediaTypes: mediaTypes.IMAGE,
      url: GONE_IMAGE_URL,
    });
    createdManifest = await db.getRepository(Manifest).save({
      title: 'Built in MMU',
      description: '',
      idCreator: owner,
      origin: manifestOrigin.CREATE,
      hash: 'h1',
      path: 'manifest.json',
    });
    fs.mkdirSync(path.join(UPLOAD_FOLDER, 'h1'), { recursive: true });
    fs.writeFileSync(
      path.join(UPLOAD_FOLDER, 'h1', 'manifest.json'),
      JSON.stringify({
        '@context': 'http://iiif.io/api/presentation/3/context.json',
        type: 'Manifest',
        items: [
          {
            type: 'Canvas',
            items: [
              {
                items: [{ body: { id: GONE_IMAGE_URL, type: 'Image' } }],
              },
            ],
          },
        ],
      }),
    );

    for (const manifest of [linkedManifest, createdManifest]) {
      await db.getRepository(LinkManifestGroup).save({
        manifest,
        user_group: personal.owner,
        rights: 'admin',
      } as any);
    }
    for (const media of [okImage, goneImage]) {
      await db.getRepository(LinkMediaGroup).save({
        media,
        user_group: personal.owner,
        rights: 'admin',
      } as any);
    }
    // The reader sees the linked manifest only.
    await db.getRepository(LinkManifestGroup).save({
      manifest: linkedManifest,
      user_group: personal.reader,
      rights: 'reader',
    } as any);

    remote = {
      [MANIFEST_URL]: () => answer(404),
      [IMAGE_URL]: () => answer(200, '', { 'content-type': 'image/jpeg' }),
      [GONE_IMAGE_URL]: () => answer(410),
    };
  }, 60000);

  afterAll(async () => {
    await app?.close();
    fs.rmSync(UPLOAD_FOLDER, { recursive: true, force: true });
    process.env = previousEnv;
  });

  it('first failed run: suspect, hidden from users, no mail', async () => {
    const report = await service.runAll(config());
    expect(report).toMatchObject({ checked: 3, fetched: 3, broken: 0 });
    expect((await row(LinkResource.MANIFEST, linkedManifest.id))?.status).toBe(
      LinkStatus.SUSPECT,
    );
    expect((await row(LinkResource.MEDIA, okImage.id))?.status).toBe(
      LinkStatus.OK,
    );
    expect(sendMail).not.toHaveBeenCalled();
    const res = await as('owner', http().get('/link-check/problems'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ manifests: {}, media: {} });
  });

  it('second failed run: broken, one digest to the owner', async () => {
    const report = await service.runAll(config());
    expect(report.broken).toBe(3);
    const created = await row(LinkResource.MANIFEST, createdManifest.id);
    expect(created).toMatchObject({
      status: LinkStatus.BROKEN,
      problem: 'media_unavailable',
      brokenMediaCount: 1,
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe('owner@example.org');
    expect(mail.text).toContain('Linked codex');
    expect(mail.text).toContain('Gone image');
    expect(mail.text).toContain('Built in MMU');
    expect(mail.text).not.toContain('Fine image');
    expect(
      (await row(LinkResource.MANIFEST, linkedManifest.id))?.notifiedAt,
    ).toBeTruthy();
  });

  it('third failed run: no new mail', async () => {
    await service.runAll(config());
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('GET /link-check/problems: only what each user can read', async () => {
    await http().get('/link-check/problems').expect(401);

    const owner = await as('owner', http().get('/link-check/problems'));
    expect(Object.keys(owner.body.manifests).map(Number).sort()).toEqual(
      [linkedManifest.id, createdManifest.id].sort(),
    );
    expect(Object.keys(owner.body.media).map(Number)).toEqual([goneImage.id]);
    expect(owner.body.manifests[linkedManifest.id]).toMatchObject({
      status: 'broken',
      problem: 'http_error',
      httpStatus: 404,
    });
    // Internal details stay for admins.
    expect(owner.body.manifests[linkedManifest.id].detail).toBeUndefined();

    const reader = await as('reader', http().get('/link-check/problems'));
    expect(Object.keys(reader.body.manifests).map(Number)).toEqual([
      linkedManifest.id,
    ]);
    expect(reader.body.media).toEqual({});

    const outsider = await as('outsider', http().get('/link-check/problems'));
    expect(outsider.body).toEqual({ manifests: {}, media: {} });
  });

  it('POST check now: rights, linked items only, never escalates', async () => {
    const url = `/link-check/manifest/${linkedManifest.id}/check`;
    await http().post(url).expect(401);
    await as('outsider', http().post(url)).expect(403);
    await as(
      'owner',
      http().post(`/link-check/manifest/${createdManifest.id}/check`),
    ).expect(400);

    // Answered from the last run (checked less than a minute ago).
    const res = await as('reader', http().post(url)).expect(200);
    expect(res.body).toMatchObject({ status: 'broken', problem: 'http_error' });

    // A CORS refusal, checked now.
    await db
      .getRepository(LinkCheck)
      .update(
        { resourceType: LinkResource.MANIFEST, resourceId: linkedManifest.id },
        { lastCheckedAt: new Date(Date.now() - 3_600_000) },
      );
    remote[MANIFEST_URL] = () =>
      answer(200, { '@context': 'x', type: 'Manifest' });
    const cors = await as('reader', http().post(url)).expect(200);
    expect(cors.body).toMatchObject({
      status: 'broken',
      problem: 'cors_blocked',
    });

    await as('outsider', http().post('/link-check/media/999999/check')).expect(
      403,
    );
  });

  it('POST /link-check/manifest/check-url: by URL, readable only', async () => {
    const url = '/link-check/manifest/check-url';
    await http().post(url).send({ url: MANIFEST_URL }).expect(401);
    await as('outsider', http().post(url).send({ url: MANIFEST_URL })).expect(
      404,
    );
    await as(
      'reader',
      http().post(url).send({ url: 'https://elsewhere.example.org/m' }),
    ).expect(404);
    await as(
      'reader',
      http()
        .post(url)
        .send({ url: ['x'] }),
    ).expect(400);
    const res = await as(
      'reader',
      http().post(url).send({ url: MANIFEST_URL }),
    ).expect(200);
    expect(res.body).toMatchObject({
      manifestId: linkedManifest.id,
      title: 'Linked codex',
      problem: 'cors_blocked',
    });
  });

  it('the link works again: ok, "works again" mail', async () => {
    remote[MANIFEST_URL] = () =>
      answer(
        200,
        { '@context': 'x', type: 'Manifest' },
        { 'access-control-allow-origin': '*' },
      );
    await service.runAll(config());
    expect((await row(LinkResource.MANIFEST, linkedManifest.id))?.status).toBe(
      LinkStatus.OK,
    );
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(sendMail.mock.calls[1][0].subject).toBe('Your links work again');
    expect(sendMail.mock.calls[1][0].text).toContain('Linked codex');
  });

  it('GET /link-check/admin and POST admin/run: admins only', async () => {
    await as('owner', http().get('/link-check/admin')).expect(403);
    await as('owner', http().post('/link-check/admin/run')).expect(403);
    const res = await as('admin', http().get('/link-check/admin')).expect(200);
    expect(res.body.total).toBe(2);
    const gone = res.body.items.find(
      (i: LinkCheck) =>
        i.resourceType === 'media' && i.resourceId === goneImage.id,
    );
    expect(gone).toMatchObject({
      title: 'Gone image',
      idCreator: users.owner.id,
      detail: expect.stringContaining('410'),
    });
    const filtered = await as(
      'admin',
      http().get('/link-check/admin?problem=media_unavailable'),
    ).expect(200);
    expect(filtered.body.total).toBe(1);
  });

  it('preferences: opting out stops the mails', async () => {
    await http().get('/link-check/preferences').expect(401);
    const before = await as('owner', http().get('/link-check/preferences'));
    expect(before.body).toEqual({ linkCheckMails: true });
    await as(
      'owner',
      http().put('/link-check/preferences').send({ linkCheckMails: 'no' }),
    ).expect(400);
    await as(
      'owner',
      http().put('/link-check/preferences').send({ linkCheckMails: false }),
    ).expect(200);

    remote[IMAGE_URL] = () => answer(404);
    await service.runAll(config());
    await service.runAll(config());
    expect((await row(LinkResource.MEDIA, okImage.id))?.status).toBe(
      LinkStatus.BROKEN,
    );
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('deleted items and fixed media lose their rows', async () => {
    await db.getRepository(Media).softDelete(okImage.id);
    remote[GONE_IMAGE_URL] = () =>
      answer(200, '', { 'content-type': 'image/png' });
    await service.runAll(config());
    expect(await row(LinkResource.MEDIA, okImage.id)).toBeNull();
    expect(await row(LinkResource.MANIFEST, createdManifest.id)).toBeNull();
    expect((await row(LinkResource.MEDIA, goneImage.id))?.status).toBe(
      LinkStatus.OK,
    );
  });
});
