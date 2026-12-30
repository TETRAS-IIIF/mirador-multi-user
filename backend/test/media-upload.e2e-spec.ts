import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import request from 'supertest';
import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { LinkMediaGroupController } from '../src/LinkModules/link-media-group/link-media-group.controller';
import { LinkMediaGroupService } from '../src/LinkModules/link-media-group/link-media-group.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkManifestGroupController } from '../src/LinkModules/link-manifest-group/link-manifest-group.controller';
import { LinkManifestGroupService } from '../src/LinkModules/link-manifest-group/link-manifest-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { SettingKeys } from '../src/BaseEntities/setting/utils.setting';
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

// jsdom's ESM dependencies don't load under Jest: replace the HTML
// post-treatment (unchanged, not under test here) by a marker, to check the
// upload chain still applies it to HTML files.
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({
  isHtmlFile: (file: Express.Multer.File) => file.mimetype === 'text/html',
  postTreatmentOfHtmlFile: (content: string) =>
    `${content}<!-- post-treated -->`,
}));

/**
 * Media and manifest uploads: file type allowlist, size limit enforced while
 * reading the request, random folder names. Real guard, controllers,
 * interceptors and disk storage; the services and the settings are faked,
 * so no database is needed. Files are written under a temporary directory.
 *
 *   npm run test:e2e -- media-upload
 */
describe('media upload (e2e)', () => {
  const SECRET = 'e2e-upload-secret';
  const MAX_UPLOAD_SIZE_MB = 1;
  const HASH = /^[0-9a-f]{40}$/;

  let app: INestApplication;
  let token: string;
  let workDir: string;
  let previousCwd: string;
  const created: any[] = [];

  const http = () => request(app.getHttpServer());
  const uploadDir = () => path.join(workDir, 'upload');
  const folders = () =>
    fs.existsSync(uploadDir()) ? fs.readdirSync(uploadDir()) : [];
  const upload = (
    content: Buffer | string,
    filename: string,
    contentType: string,
  ) =>
    http()
      .post('/link-media-group/media/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('idCreator', '1')
      .field('user_group', JSON.stringify({ id: 1 }))
      .attach('file', Buffer.from(content), { filename, contentType });

  beforeAll(async () => {
    previousCwd = process.cwd();
    workDir = path.dirname(UPLOAD_FOLDER);
    // UPLOAD_FOLDER is relative to the working directory.
    process.chdir(workDir);
    process.env.JWT_SECRET = SECRET;

    const moduleRef = await Test.createTestingModule({
      imports: [noPlansModule, JwtModule.register({})],
      controllers: [LinkMediaGroupController, LinkManifestGroupController],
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
        {
          provide: LinkMediaGroupService,
          useValue: {
            createMedia: async (dto: any) => {
              created.push(dto);
              return dto;
            },
            // Re-upload: the caller administers media 1, whose file is
            // edit.html in the folder of the last upload.
            getHighestRightForMedia: async () => ({
              rights: 'admin',
              media: {
                hash: created[created.length - 1]?.hash,
                path: 'edit.html',
                origin: 'upload',
              },
            }),
          },
        },
        {
          provide: LinkUserGroupService,
          // The caller administers every group (rights checks pass).
          useValue: {
            getHighestRightForGroup: async (groupId: number) => ({
              rights: 'admin',
              user_group: { id: groupId },
            }),
            findUserPersonalGroup: async () => ({ id: 1 }),
          },
        },
        {
          provide: LinkManifestGroupService,
          useValue: { createManifest: async (dto: any) => dto },
        },
        {
          provide: SettingsService,
          useValue: {
            get: async (key: string) =>
              key === SettingKeys.MAX_UPLOAD_SIZE
                ? String(MAX_UPLOAD_SIZE_MB)
                : null,
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    token = await moduleRef
      .get(JwtService)
      .signAsync(
        { sub: 1, user: 'uploader', isEmailConfirmed: true },
        { secret: SECRET },
      );
  });

  afterAll(async () => {
    await app?.close();
    process.chdir(previousCwd);
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('refuses an upload without a token (401) and writes nothing', async () => {
    const before = folders().length;
    await http()
      .post('/link-media-group/media/upload')
      .attach('file', Buffer.from('<p>x</p>'), {
        filename: 'a.html',
        contentType: 'text/html',
      })
      .expect(401);
    expect(folders()).toHaveLength(before);
  });

  it('stores an image in a random 40-hex folder, with its thumbnail', async () => {
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#c00' },
    })
      .png()
      .toBuffer();
    const first = await upload(png, 'page.png', 'image/png').expect(201);
    const second = await upload(png, 'page.png', 'image/png').expect(201);

    expect(first.body.hash).toMatch(HASH);
    expect(second.body.hash).toMatch(HASH);
    expect(first.body.hash).not.toEqual(second.body.hash);
    expect(first.body.mediaTypes).toBe('image');
    const dir = path.join(uploadDir(), first.body.hash);
    expect(fs.readdirSync(dir).sort()).toEqual(['page.png', 'thumbnail.webp']);
  });

  describe('image pixel limit (MEDIA_MAX_INPUT_PIXELS)', () => {
    const previous = process.env.MEDIA_MAX_INPUT_PIXELS;
    afterEach(() => {
      if (previous === undefined) delete process.env.MEDIA_MAX_INPUT_PIXELS;
      else process.env.MEDIA_MAX_INPUT_PIXELS = previous;
    });
    const png = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 3, background: '#0c0' } })
        .png()
        .toBuffer();

    it('refuses an image over the limit with a 422, a message, and no folder or media', async () => {
      process.env.MEDIA_MAX_INPUT_PIXELS = '1000';
      const before = folders().length;
      const count = created.length;
      const res = await upload(await png(50, 40), 'scan.png', 'image/png');
      expect(res.status).toBe(422);
      expect(res.body.error).toBe('IMAGE_TOO_LARGE');
      expect(res.body.message).toContain('50 x 40 pixels');
      expect(folders()).toHaveLength(before);
      expect(created).toHaveLength(count);
    });

    it('accepts an image within the limit', async () => {
      process.env.MEDIA_MAX_INPUT_PIXELS = '2000';
      await upload(await png(50, 40), 'scan.png', 'image/png').expect(201);
    });

    it('refuses a file that is not a readable image with a 422', async () => {
      const before = folders().length;
      const res = await upload('not a png', 'broken.png', 'image/png');
      expect(res.status).toBe(422);
      expect(res.body.error).toBe('IMAGE_UNREADABLE');
      expect(folders()).toHaveLength(before);
    });
  });

  it('accepts HTML and still runs the HTML post-treatment', async () => {
    const res = await upload(
      '<html><head></head><body><h1>Title</h1></body></html>',
      'doc.html',
      'text/html',
    ).expect(201);
    expect(res.body.hash).toMatch(HASH);
    const stored = fs.readFileSync(
      path.join(uploadDir(), res.body.hash, 'doc.html'),
      'utf-8',
    );
    expect(stored).toContain('<!-- post-treated -->');
  });

  it.each([
    ['logo.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>'],
    ['run.exe', 'application/octet-stream', 'MZ'],
    ['fake.png', 'text/html', '<script>alert(1)</script>'],
    ['clip.mp4', 'video/mp4', 'x'],
  ])(
    'refuses %s (%s) with a 415 and leaves no folder',
    async (name, mime, body) => {
      const before = folders().length;
      await upload(body, name, mime).expect(415);
      expect(folders()).toHaveLength(before);
    },
  );

  it('refuses a file over MAX_UPLOAD_SIZE with a 413 and leaves nothing', async () => {
    const before = folders().length;
    const big = Buffer.alloc(MAX_UPLOAD_SIZE_MB * 1024 * 1024 + 1, 'a');
    await upload(big, 'big.txt', 'text/plain').expect(413);
    expect(folders()).toHaveLength(before);
  });

  it('accepts a file of exactly MAX_UPLOAD_SIZE', async () => {
    const exact = Buffer.alloc(MAX_UPLOAD_SIZE_MB * 1024 * 1024, 'a');
    await upload(exact, 'exact.txt', 'text/plain').expect(201);
  });

  describe('tags (folder upload)', () => {
    const uploadWithTags = (tags: string) =>
      http()
        .post('/link-media-group/media/upload')
        .set('Authorization', `Bearer ${token}`)
        .field('idCreator', '1')
        .field('user_group', JSON.stringify({ id: 1 }))
        .field('tags', tags)
        .attach('file', Buffer.from('x'), {
          filename: 'p01.txt',
          contentType: 'text/plain',
        });

    it('stores the tags sent with the file, trimmed and once each', async () => {
      await uploadWithTags(JSON.stringify([' Codex ', 'Codex', ''])).expect(
        201,
      );
      expect(created[created.length - 1].tags).toEqual(['Codex']);
    });

    it('stores no tag when none is sent', async () => {
      await upload('x', 'p02.txt', 'text/plain').expect(201);
      expect(created[created.length - 1]).not.toHaveProperty('tags');
    });

    it.each([
      ['not JSON', 'Codex'],
      ['not an array', JSON.stringify({ a: 1 })],
      ['not strings', JSON.stringify([1])],
      ['too long', JSON.stringify(['x'.repeat(101)])],
    ])(
      'refuses tags that are %s (400) and leaves no folder',
      async (_, tags) => {
        const before = folders().length;
        const count = created.length;
        await uploadWithTags(tags).expect(400);
        expect(folders()).toHaveLength(before);
        expect(created).toHaveLength(count);
      },
    );
  });

  it('answers 400 when no file is sent', async () => {
    await http()
      .post('/link-media-group/media/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('idCreator', '1')
      .expect(400);
  });

  describe('re-upload (text editor and replace)', () => {
    let hash: string;
    beforeAll(async () => {
      const res = await upload(
        '<html><body><p>v1</p></body></html>',
        'edit.html',
        'text/html',
      ).expect(201);
      hash = res.body.hash;
    });
    const reupload = (content: Buffer | string, contentType: string) =>
      http()
        .post('/link-media-group/media/reupload')
        .set('Authorization', `Bearer ${token}`)
        .field('fileName', 'edit.html')
        .field('mediaId', '1')
        .field('hash', hash)
        .attach('file', Buffer.from(content), {
          filename: 'edit.html',
          contentType,
        });

    it('accepts edited HTML sent as text/plain', async () => {
      await reupload(
        '<html><body><p>v2</p></body></html>',
        'text/plain;charset=utf-8',
      ).expect(201);
      expect(
        fs.readFileSync(path.join(uploadDir(), hash, 'edit.html'), 'utf-8'),
      ).toContain('v2');
      expect(fs.readdirSync(path.join(uploadDir(), hash))).toEqual([
        'edit.html',
      ]);
    });

    it('refuses a re-upload over MAX_UPLOAD_SIZE (413) and keeps the current file', async () => {
      const big = Buffer.alloc(MAX_UPLOAD_SIZE_MB * 1024 * 1024 + 1, 'a');
      await reupload(big, 'text/plain').expect(413);
      expect(fs.readdirSync(path.join(uploadDir(), hash))).toEqual([
        'edit.html',
      ]);
      expect(
        fs.readFileSync(path.join(uploadDir(), hash, 'edit.html'), 'utf-8'),
      ).toContain('v2');
    });

    it('refuses an SVG re-upload (415)', async () => {
      await http()
        .post('/link-media-group/media/reupload')
        .set('Authorization', `Bearer ${token}`)
        .field('mediaId', '1')
        .attach('file', Buffer.from('<svg/>'), {
          filename: 'edit.svg',
          contentType: 'image/svg+xml',
        })
        .expect(415);
    });

    it('refuses a re-upload without a token (401)', async () => {
      await http()
        .post('/link-media-group/media/reupload')
        .field('fileName', 'edit.html')
        .field('hash', hash)
        .attach('file', Buffer.from('x'), {
          filename: 'edit.html',
          contentType: 'text/plain',
        })
        .expect(401);
    });
  });

  describe('manifest upload', () => {
    const uploadManifest = (content: Buffer | string, filename: string) =>
      http()
        .post('/link-manifest-group/manifest/upload')
        .set('Authorization', `Bearer ${token}`)
        .field('idCreator', '1')
        .attach('file', Buffer.from(content), {
          filename,
          contentType: 'application/json',
        });

    it('stores a manifest in a random 40-hex folder', async () => {
      const res = await uploadManifest('{"id":"m"}', 'm.json').expect(201);
      expect(res.body.hash).toMatch(HASH);
      expect(
        fs.existsSync(path.join(uploadDir(), res.body.hash, 'm.json')),
      ).toBe(true);
    });

    it('refuses a manifest over MAX_UPLOAD_SIZE (413)', async () => {
      const before = folders().length;
      const big = Buffer.alloc(MAX_UPLOAD_SIZE_MB * 1024 * 1024 + 1, ' ');
      await uploadManifest(big, 'big.json').expect(413);
      expect(folders()).toHaveLength(before);
    });

    it('refuses a manifest upload without a token (401)', async () => {
      await http()
        .post('/link-manifest-group/manifest/upload')
        .attach('file', Buffer.from('{}'), {
          filename: 'm.json',
          contentType: 'application/json',
        })
        .expect(401);
    });
  });
});
