// jsdom ships ESM that this Jest setup cannot load; HTML post-processing is
// not under test here.
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({
  isHtmlFile: () => false,
  postTreatmentOfHtmlFile: (html: string) => html,
}));

import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import request from 'supertest';
import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { LinkMediaGroupController } from '../src/LinkModules/link-media-group/link-media-group.controller';
import { LinkMediaGroupService } from '../src/LinkModules/link-media-group/link-media-group.service';
import { LinkMediaGroup } from '../src/LinkModules/link-media-group/entities/link-media-group.entity';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { MediaService } from '../src/BaseEntities/media/media.service';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { MediaGroupRights } from '../src/enum/rights';
import { mediaOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';
import { UserGroupTypes } from '../src/enum/user-group-types';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { UPLOAD_FOLDER } from '../src/utils/constants';

// UPLOAD_FOLDER is absolute, fixed when the module loads: point it at a
// temporary folder before the app is built (the test works in its parent).
jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-uploads-'));
  return {
    ...jest.requireActual('../src/utils/constants'),
    UPLOAD_FOLDER: path.join(dir, 'upload'),
  };
});

/**
 * Media reupload against a real MariaDB. Needs a throwaway database:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- media-reupload
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Rights come from real media/group rows; the user's
 * group memberships are mocked. Files are written to a temporary working
 * directory (UPLOAD_FOLDER is relative to it).
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('media reupload (e2e, real DB)', () => {
  const SECRET = 'e2e-media-reupload-secret';
  const OWNER = 20;
  const EDITOR = 21;
  const READER = 22;
  const OUTSIDER = 23;
  const HASH = 'abc123hash';
  const OTHER_HASH = 'otherhash456';

  let app: INestApplication;
  let db: DataSource;
  let tokens: Record<number, string>;
  let cwd: string;
  let workDir: string;
  let personalGroups: Record<number, UserGroup>;
  let ownerMedia: Media;
  let linkMedia: Media;
  let maxUploadSizeMb: string | null;

  const http = () => request(app.getHttpServer());
  const as = (user: number, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[user]}`);
  const upload = (dir: string) => path.join(workDir, 'upload', dir);
  const reupload = (
    fields: Record<string, string>,
    content = 'new content',
    name = 'notes.txt',
  ) => {
    let req = http().post('/link-media-group/media/reupload');
    for (const [key, value] of Object.entries(fields)) {
      req = req.field(key, value);
    }
    return req.attach('file', Buffer.from(content), {
      filename: name,
      contentType: 'text/plain',
    });
  };
  const filesIn = (dir: string) =>
    fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];

  beforeAll(async () => {
    cwd = process.cwd();
    workDir = path.dirname(UPLOAD_FOLDER);
    process.chdir(workDir);
    process.env.JWT_SECRET = SECRET;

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
        TypeOrmModule.forFeature([LinkMediaGroup, Media, UserGroup]),
      ],
      controllers: [LinkMediaGroupController],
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
        LinkMediaGroupService,
        {
          provide: UserGroupService,
          useValue: {
            findUserPersonalGroup: async (userId: number) =>
              personalGroups[userId],
          },
        },
        {
          provide: LinkUserGroupService,
          useValue: { findALlGroupsForUser: async () => [] },
        },
        { provide: MediaService, useValue: {} },
        {
          provide: SettingsService,
          useValue: { get: async () => maxUploadSizeMb },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = moduleRef.get(DataSource);

    const groups = db.getRepository(UserGroup);
    personalGroups = {};
    for (const id of [OWNER, EDITOR, READER, OUTSIDER]) {
      personalGroups[id] = await groups.save({
        title: `user ${id}`,
        ownerId: id,
        type: UserGroupTypes.PERSONAL,
      });
    }

    const jwt = moduleRef.get(JwtService);
    tokens = {};
    for (const id of [OWNER, EDITOR, READER, OUTSIDER]) {
      tokens[id] = await jwt.signAsync(
        { sub: id, user: `user${id}`, isEmailConfirmed: true },
        { secret: SECRET },
      );
    }
  });

  afterAll(async () => {
    await app?.close();
    if (cwd) process.chdir(cwd);
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    maxUploadSizeMb = null;
    await db.query('DELETE FROM link_media_group');
    await db.query('DELETE FROM media');
    fs.rmSync(path.join(workDir, 'upload'), { recursive: true, force: true });
    fs.rmSync(path.join(workDir, 'outside'), { recursive: true, force: true });

    const medias = db.getRepository(Media);
    const links = db.getRepository(LinkMediaGroup);
    ownerMedia = await medias.save({
      title: 'notes.txt',
      description: 'notes',
      path: 'notes.txt',
      hash: HASH,
      origin: mediaOrigin.UPLOAD,
      mediaTypes: mediaTypes.OTHER,
      idCreator: OWNER,
    });
    linkMedia = await medias.save({
      title: 'remote',
      description: 'remote',
      url: 'https://example.org/image.png',
      hash: OTHER_HASH,
      origin: mediaOrigin.LINK,
      mediaTypes: mediaTypes.IMAGE,
      idCreator: OWNER,
    });
    for (const [user, rights, media] of [
      [OWNER, MediaGroupRights.ADMIN, ownerMedia],
      [EDITOR, MediaGroupRights.EDITOR, ownerMedia],
      [READER, MediaGroupRights.READER, ownerMedia],
      [OWNER, MediaGroupRights.ADMIN, linkMedia],
    ] as const) {
      await links.save({ rights, media, user_group: personalGroups[user] });
    }

    fs.mkdirSync(upload(HASH), { recursive: true });
    fs.writeFileSync(path.join(upload(HASH), 'notes.txt'), 'old content');
  });

  const original = () =>
    fs.readFileSync(path.join(upload(HASH), 'notes.txt'), 'utf-8');

  it('refuses a request without a token (401)', async () => {
    await reupload({ mediaId: String(ownerMedia.id) }).expect(401);
    expect(original()).toBe('old content');
    expect(filesIn(upload(HASH))).toEqual(['notes.txt']);
  });

  it("refuses another user's media (403) and writes nothing", async () => {
    await as(OUTSIDER, reupload({ mediaId: String(ownerMedia.id) })).expect(
      403,
    );
    expect(original()).toBe('old content');
    expect(filesIn(upload(HASH))).toEqual(['notes.txt']);
  });

  it('refuses a reader (403)', async () => {
    await as(READER, reupload({ mediaId: String(ownerMedia.id) })).expect(403);
    expect(original()).toBe('old content');
  });

  it('refuses an unknown media (403)', async () => {
    await as(OWNER, reupload({ mediaId: '999999' })).expect(403);
  });

  it('refuses a missing or malformed mediaId (400)', async () => {
    await as(OWNER, reupload({})).expect(400);
    await as(OWNER, reupload({ mediaId: '../1' })).expect(400);
    await as(OWNER, reupload({ mediaId: `${ownerMedia.id} OR 1=1` })).expect(
      400,
    );
    expect(original()).toBe('old content');
  });

  it('refuses a mediaId sent after the file (400)', async () => {
    await as(
      OWNER,
      http()
        .post('/link-media-group/media/reupload')
        .attach('file', Buffer.from('x'), {
          filename: 'notes.txt',
          contentType: 'text/plain',
        })
        .field('mediaId', String(ownerMedia.id)),
    ).expect(400);
    expect(original()).toBe('old content');
  });

  it('refuses a linked media, which has no uploaded file (400)', async () => {
    await as(OWNER, reupload({ mediaId: String(linkMedia.id) })).expect(400);
    expect(filesIn(upload(OTHER_HASH))).toEqual([]);
  });

  it('ignores a traversal in the legacy hash and fileName fields', async () => {
    await as(
      OWNER,
      reupload({
        mediaId: String(ownerMedia.id),
        hash: '../outside',
        fileName: '../../outside/pwned.txt',
      }),
    ).expect(201);
    expect(fs.existsSync(path.join(workDir, 'outside'))).toBe(false);
    expect(original()).toBe('new content');
  });

  it('refuses a media row whose stored path leaves its folder (400)', async () => {
    await db.getRepository(Media).update(ownerMedia.id, {
      hash: '..',
      path: 'outside/pwned.txt',
    });
    await as(OWNER, reupload({ mediaId: String(ownerMedia.id) })).expect(400);
    await db
      .getRepository(Media)
      .update(ownerMedia.id, { hash: HASH, path: '../../outside/pwned.txt' });
    await as(OWNER, reupload({ mediaId: String(ownerMedia.id) })).expect(400);
    expect(fs.existsSync(path.join(workDir, 'outside'))).toBe(false);
    expect(filesIn(path.join(workDir, 'upload'))).toEqual([HASH]);
    expect(original()).toBe('old content');
  });

  it('lets the owner replace the file at the same URL (201)', async () => {
    await as(OWNER, reupload({ mediaId: String(ownerMedia.id) })).expect(201);
    expect(original()).toBe('new content');
    // No temporary file left behind.
    expect(filesIn(upload(HASH))).toEqual(['notes.txt']);
  });

  it('lets an editor replace the file (201)', async () => {
    await as(
      EDITOR,
      reupload({ mediaId: String(ownerMedia.id) }, 'from editor'),
    ).expect(201);
    expect(original()).toBe('from editor');
  });

  it('refuses a file over the size limit (413) and keeps the original', async () => {
    maxUploadSizeMb = '1';
    await as(
      OWNER,
      reupload({ mediaId: String(ownerMedia.id) }, 'x'.repeat(1024 * 1024 + 1)),
    ).expect(413);
    expect(original()).toBe('old content');
    expect(filesIn(upload(HASH))).toEqual(['notes.txt']);
  });

  it('replaces an image and regenerates its thumbnail (201)', async () => {
    await db.getRepository(Media).update(ownerMedia.id, {
      path: 'image.png',
      mediaTypes: mediaTypes.IMAGE,
    });
    const png = await sharp({
      create: { width: 4, height: 4, channels: 3, background: '#f00' },
    })
      .png()
      .toBuffer();
    await as(
      OWNER,
      http()
        .post('/link-media-group/media/reupload')
        .field('mediaId', String(ownerMedia.id))
        .attach('file', png, {
          filename: 'image.png',
          contentType: 'image/png',
        }),
    ).expect(201);
    expect(fs.readFileSync(path.join(upload(HASH), 'image.png'))).toEqual(png);
    expect(filesIn(upload(HASH))).toEqual([
      'image.png',
      'notes.txt',
      'thumbnail.webp',
    ]);
  });

  it('refuses an image over the pixel limit (422) and keeps the current file and thumbnail', async () => {
    const previous = process.env.MEDIA_MAX_INPUT_PIXELS;
    process.env.MEDIA_MAX_INPUT_PIXELS = '1000';
    try {
      await db.getRepository(Media).update(ownerMedia.id, {
        path: 'image.png',
        mediaTypes: mediaTypes.IMAGE,
      });
      const current = Buffer.from('current image');
      const thumbnail = Buffer.from('current thumbnail');
      fs.writeFileSync(path.join(upload(HASH), 'image.png'), current);
      fs.writeFileSync(path.join(upload(HASH), 'thumbnail.webp'), thumbnail);
      const png = await sharp({
        create: { width: 50, height: 40, channels: 3, background: '#00f' },
      })
        .png()
        .toBuffer();
      const res = await as(
        OWNER,
        http()
          .post('/link-media-group/media/reupload')
          .field('mediaId', String(ownerMedia.id))
          .attach('file', png, {
            filename: 'image.png',
            contentType: 'image/png',
          }),
      ).expect(422);
      expect(res.body.error).toBe('IMAGE_TOO_LARGE');
      expect(fs.readFileSync(path.join(upload(HASH), 'image.png'))).toEqual(
        current,
      );
      expect(
        fs.readFileSync(path.join(upload(HASH), 'thumbnail.webp')),
      ).toEqual(thumbnail);
      expect(filesIn(upload(HASH))).toEqual([
        'image.png',
        'notes.txt',
        'thumbnail.webp',
      ]);
    } finally {
      if (previous === undefined) delete process.env.MEDIA_MAX_INPUT_PIXELS;
      else process.env.MEDIA_MAX_INPUT_PIXELS = previous;
    }
  });
});
