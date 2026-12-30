// jsdom (ESM) does not load under ts-jest; HTML uploads are not exercised.
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({}));

// UPLOAD_FOLDER is absolute, fixed when the module loads: a temporary one.
jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  return {
    ...jest.requireActual('../src/utils/constants'),
    UPLOAD_FOLDER: fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-validate-')),
  };
});

// Media type checks fetch the URL: no network in tests, every URL is an
// image.
jest.mock('../src/utils/Custom_pipes/utils', () => ({
  ...jest.requireActual('../src/utils/Custom_pipes/utils'),
  isVideo: jest.fn(async () => false),
  isPeerTubeVideo: jest.fn(async () => false),
  isImage: jest.fn(async () => true),
}));

import { noPlansModule } from '../src/plans/no-plans.testing';
import * as fs from 'fs';
import * as path from 'path';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { LinkManifestGroupController } from '../src/LinkModules/link-manifest-group/link-manifest-group.controller';
import { LinkManifestGroupService } from '../src/LinkModules/link-manifest-group/link-manifest-group.service';
import { LinkManifestGroup } from '../src/LinkModules/link-manifest-group/entities/link-manifest-group.entity';
import { ManifestService } from '../src/BaseEntities/manifest/manifest.service';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { UPLOAD_FOLDER } from '../src/utils/constants';

/**
 * IIIF check of manifests: POST /link-manifest-group/manifest/validate, and
 * MANIFEST_VALIDATION (off / warn / reject) on JSON edits and uploads.
 * Real guard, JWT, controller and manifest service; the database layer is
 * faked (no DB needed), files go to a temporary upload folder.
 */
describe('manifest validation (e2e)', () => {
  const SECRET = 'e2e-manifest-validation-secret';
  const OWNER = 42;
  const OTHER = 43;
  const MANIFEST_ID = 5;
  const HASH = 'hosted';
  const FILE = 'm.json';
  let app: INestApplication;
  let ownerToken: string;
  let otherToken: string;

  const stored = {
    id: MANIFEST_ID,
    origin: 'upload',
    hash: HASH,
    path: FILE,
  };
  const manifestService = {
    findOne: jest.fn(async (id: number) =>
      id === MANIFEST_ID ? { ...stored } : null,
    ),
    create: jest.fn(async (m) => ({ id: 9, ...m })),
  };
  const linkRepository = {
    create: jest.fn((x) => x),
    // What grantLink reads to write the link.
    metadata: {
      tableName: 'link_manifest_group',
      findRelationWithPropertyPath: (name: string) => ({
        joinColumns: [{ databaseName: name }],
      }),
    },
    query: jest.fn(async () => ({ insertId: 1 })),
  };

  const valid = {
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id: 'https://files.example.org/hosted/m.json',
    type: 'Manifest',
    label: { en: ['Hosted'] },
    items: [
      {
        id: 'https://files.example.org/hosted/m.json/canvas/1',
        type: 'Canvas',
        label: { en: ['p. 1'] },
        width: 100,
        height: 80,
        items: [
          {
            id: 'https://files.example.org/hosted/m.json/canvas/1/page/1',
            type: 'AnnotationPage',
            items: [
              {
                id: 'https://files.example.org/hosted/m.json/canvas/1/anno/1',
                type: 'Annotation',
                motivation: 'painting',
                target: 'https://files.example.org/hosted/m.json/canvas/1',
                body: { id: 'https://files.example.org/p.jpg', type: 'Image' },
              },
            ],
          },
        ],
      },
    ],
  };
  /** No label, a canvas without size: two errors. */
  const invalid = {
    ...valid,
    label: undefined,
    items: [{ ...valid.items[0], width: undefined, height: undefined }],
  };
  const storedFile = path.join(UPLOAD_FOLDER, HASH, FILE);
  const ORIGINAL = '{"original":true}';

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [noPlansModule, JwtModule.register({})],
      controllers: [LinkManifestGroupController],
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
        LinkManifestGroupService,
        {
          provide: getRepositoryToken(LinkManifestGroup),
          useValue: linkRepository,
        },
        { provide: ManifestService, useValue: manifestService },
        {
          provide: UserGroupService,
          useValue: { findUserPersonalGroup: async () => ({ id: 7 }) },
        },
        { provide: LinkUserGroupService, useValue: {} },
        // Upload size limit: the env default.
        { provide: SettingsService, useValue: { get: async () => null } },
      ],
    }).compile();
    // The owner administers the manifest; the other user has no right.
    jest
      .spyOn(
        moduleRef.get(LinkManifestGroupService),
        'getHighestRightForManifest',
      )
      .mockImplementation(async (userId: number) =>
        userId === OWNER ? ({ rights: 'admin' } as LinkManifestGroup) : null,
      );
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    const jwt = moduleRef.get(JwtService);
    const sign = (sub: number) =>
      jwt.signAsync(
        { sub, isEmailConfirmed: true },
        { secret: SECRET, expiresIn: '1h' },
      );
    ownerToken = await sign(OWNER);
    otherToken = await sign(OTHER);
  });

  afterAll(async () => {
    await app?.close();
    fs.rmSync(UPLOAD_FOLDER, { recursive: true, force: true });
    delete process.env.MANIFEST_VALIDATION;
  });

  beforeEach(() => {
    delete process.env.MANIFEST_VALIDATION;
    jest.clearAllMocks();
    fs.mkdirSync(path.dirname(storedFile), { recursive: true });
    fs.writeFileSync(storedFile, ORIGINAL);
  });

  const http = () => request(app.getHttpServer());
  const readStored = () => fs.readFileSync(storedFile, 'utf-8');

  describe('POST /link-manifest-group/manifest/validate', () => {
    const validate = (body: unknown, token?: string) => {
      const req = http().post('/link-manifest-group/manifest/validate');
      if (token) req.set('Authorization', `Bearer ${token}`);
      return req.send(body as object);
    };

    it('needs a login', async () => {
      await validate({ json: valid }).expect(401);
      await validate({ json: valid }, 'not-a-token').expect(401);
    });

    it('answers the issues, stores nothing', async () => {
      const ok = await validate({ json: valid }, ownerToken).expect(200);
      expect(ok.body).toEqual({ valid: true, version: 3, issues: [] });

      const bad = await validate({ json: invalid }, otherToken).expect(200);
      expect(bad.body.valid).toBe(false);
      expect(bad.body.issues).toEqual([
        {
          severity: 'error',
          code: 'missing-label',
          path: '/label',
          message: 'The manifest has no "label".',
        },
        {
          severity: 'error',
          code: 'missing-dimensions',
          path: '/items/0',
          message:
            'Canvas 1 has no size: give "width" and "height" (images) or "duration" (audio).',
        },
      ]);
      expect(manifestService.create).not.toHaveBeenCalled();
      expect(manifestService.findOne).not.toHaveBeenCalled();
      expect(readStored()).toBe(ORIGINAL);
    });

    it('checks whatever the mode, even off', async () => {
      process.env.MANIFEST_VALIDATION = 'off';
      const res = await validate({ json: 'x' }, ownerToken).expect(200);
      expect(res.body.issues[0].code).toBe('not-an-object');
    });
  });

  describe('PATCH /link-manifest-group/manifest/updateJson', () => {
    const update = (json: unknown, token = ownerToken) =>
      http()
        .patch('/link-manifest-group/manifest/updateJson')
        .set('Authorization', `Bearer ${token}`)
        .send({ manifestId: MANIFEST_ID, json });

    it('needs a login and the update right', async () => {
      await http()
        .patch('/link-manifest-group/manifest/updateJson')
        .send({ manifestId: MANIFEST_ID, json: valid })
        .expect(401);
      await update(valid, otherToken).expect(403);
      expect(readStored()).toBe(ORIGINAL);
    });

    it('warn (default): saves an invalid manifest and returns its issues', async () => {
      const res = await update(invalid).expect(200);
      expect(res.body.message).toBe('JSON file replaced successfully');
      expect(res.body.validation.valid).toBe(false);
      expect(res.body.validation.issues.map((i) => i.code)).toEqual([
        'missing-label',
        'missing-dimensions',
      ]);
      expect(JSON.parse(readStored()).id).toBe(valid.id);
    });

    it('off: saves without check, answers as before', async () => {
      process.env.MANIFEST_VALIDATION = 'off';
      const res = await update(invalid).expect(200);
      expect(res.body).toEqual({ message: 'JSON file replaced successfully' });
      expect(JSON.parse(readStored()).id).toBe(valid.id);
    });

    it('reject: refuses an invalid manifest with its issues, keeps the file', async () => {
      process.env.MANIFEST_VALIDATION = 'reject';
      const res = await update(invalid).expect(400);
      expect(res.body.message).toBe(
        'The manifest is not valid IIIF: The manifest has no "label". (and 1 more errors)',
      );
      expect(res.body.validation.issues).toHaveLength(2);
      expect(readStored()).toBe(ORIGINAL);
    });

    it('reject: saves a manifest with warnings only', async () => {
      process.env.MANIFEST_VALIDATION = 'reject';
      const res = await update({ ...valid, label: 'Plain string' }).expect(200);
      expect(res.body.validation).toMatchObject({
        valid: true,
        issues: [{ severity: 'warning', code: 'invalid-label' }],
      });
      expect(JSON.parse(readStored()).label).toBe('Plain string');
    });

    it('never checks a linked manifest: refused as before', async () => {
      process.env.MANIFEST_VALIDATION = 'reject';
      manifestService.findOne.mockResolvedValueOnce({
        ...stored,
        origin: 'link',
      });
      await update(invalid).expect(415);
    });
  });

  describe('POST /link-manifest-group/manifest/upload', () => {
    const upload = (json: unknown) =>
      http()
        .post('/link-manifest-group/manifest/upload')
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach(
          'file',
          Buffer.from(typeof json === 'string' ? json : JSON.stringify(json)),
          'upload.json',
        );
    const uploadFolders = () =>
      fs.readdirSync(UPLOAD_FOLDER).filter((name) => name !== HASH);

    afterEach(() => {
      for (const name of uploadFolders()) {
        fs.rmSync(path.join(UPLOAD_FOLDER, name), { recursive: true });
      }
    });

    it('warn: stores the file and returns its issues', async () => {
      const res = await upload(invalid).expect(201);
      expect(res.body.identifiers).toEqual([{ id: 1 }]);
      expect(res.body.validation.valid).toBe(false);
      expect(manifestService.create).toHaveBeenCalled();
      expect(uploadFolders()).toHaveLength(1);
    });

    it('reject: removes an invalid file, stores nothing', async () => {
      process.env.MANIFEST_VALIDATION = 'reject';
      const res = await upload('{ not json').expect(400);
      expect(res.body.validation.issues[0].code).toBe('invalid-json');
      await upload(invalid).expect(400);
      expect(manifestService.create).not.toHaveBeenCalled();
      expect(uploadFolders()).toEqual([]);

      await upload(valid).expect(201);
      expect(uploadFolders()).toHaveLength(1);
    });
  });

  describe('POST /link-manifest-group/manifest/creation/preview', () => {
    const body = {
      manifestMedias: [
        {
          label: 'p. 1',
          media: [
            { value: 'https://example.org/p1.jpg', width: 100, height: 80 },
          ],
        },
      ],
      title: 'Draft',
      manifestThumbnail: '',
    };
    const preview = (payload: object, token?: string) => {
      const req = http().post('/link-manifest-group/manifest/creation/preview');
      if (token) req.set('Authorization', `Bearer ${token}`);
      return req.send(payload);
    };
    const folders = () => fs.readdirSync(UPLOAD_FOLDER);

    beforeAll(() => {
      process.env.CADDY_URL = 'https://files.example.org';
    });
    afterAll(() => {
      delete process.env.CADDY_URL;
    });

    it('needs a login', async () => {
      await preview(body).expect(401);
      await preview(body, 'not-a-token').expect(401);
    });

    it('returns the manifest the creation would write, checked, and stores nothing', async () => {
      process.env.MANIFEST_VALIDATION = 'reject';
      const before = folders();
      // Any logged-in user may create a manifest, so may preview one.
      const res = await preview(body, otherToken).expect(200);
      expect(res.body.manifest).toMatchObject({
        type: 'Manifest',
        label: { en: ['Draft'] },
        items: [
          {
            type: 'Canvas',
            label: { en: ['p. 1'] },
            width: 100,
            height: 80,
          },
        ],
      });
      expect(res.body.manifest.id).toMatch(
        /^https:\/\/files\.example\.org\/[0-9a-f]+\/Draft\.json\/$/,
      );
      expect(res.body.validation).toEqual({
        valid: true,
        version: 3,
        issues: [],
      });
      expect(folders()).toEqual(before);
      expect(manifestService.create).not.toHaveBeenCalled();
      expect(linkRepository.query).not.toHaveBeenCalled();
    });

    it('refuses what the creation refuses', async () => {
      await preview({ ...body, title: '' }, ownerToken).expect(400);
      await preview({ ...body, manifestMedias: 'x' }, ownerToken).expect(400);
      expect(manifestService.create).not.toHaveBeenCalled();
    });
  });
});
