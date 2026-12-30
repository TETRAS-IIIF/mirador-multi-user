// jsdom (ESM) does not load under ts-jest; the HTML upload checks are not
// exercised here.
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({}));

import { noPlansModule } from '../src/plans/no-plans.testing';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { LinkManifestGroupController } from '../src/LinkModules/link-manifest-group/link-manifest-group.controller';
import { LinkManifestGroupService } from '../src/LinkModules/link-manifest-group/link-manifest-group.service';
import { LinkManifestGroup } from '../src/LinkModules/link-manifest-group/entities/link-manifest-group.entity';
import { ManifestService } from '../src/BaseEntities/manifest/manifest.service';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkMediaGroupController } from '../src/LinkModules/link-media-group/link-media-group.controller';
import { LinkMediaGroupService } from '../src/LinkModules/link-media-group/link-media-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * The routes that make the backend fetch a URL given by the user refuse
 * internal destinations. Real guard, JWT, controllers, interceptor and
 * manifest service; the database layer is faked (no DB needed). A local
 * HTTP server stands for a self-hosted IIIF server.
 */
describe('server-side fetch of user URLs (e2e)', () => {
  const SECRET = 'e2e-safe-fetch-secret';
  const USER = 42;
  let app: INestApplication;
  let token: string;
  let server: http.Server;
  let port: number;
  let fetchedPaths: string[];
  const manifestService = { create: jest.fn(async (m) => ({ id: 1, ...m })) };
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
  const mediaService = { createMedia: jest.fn(async (m) => ({ id: 2, ...m })) };

  const manifest = {
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id: 'https://iiif.example.org/manifest.json',
    type: 'Manifest',
    items: [],
  };

  beforeAll(async () => {
    fetchedPaths = [];
    server = http.createServer((req, res) => {
      fetchedPaths.push(req.url ?? '');
      if (req.url === '/manifest.json') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(manifest));
      } else if (req.url === '/to-metadata') {
        res.writeHead(302, { location: 'http://169.254.169.254/latest/' });
        res.end();
      } else {
        res.setHeader('content-type', 'text/plain');
        res.end('a document');
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    port = (server.address() as AddressInfo).port;

    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [noPlansModule, JwtModule.register({})],
      controllers: [LinkManifestGroupController, LinkMediaGroupController],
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
        { provide: LinkMediaGroupService, useValue: mediaService },
        { provide: SettingsService, useValue: { get: async () => 'false' } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    token = await moduleRef
      .get(JwtService)
      .signAsync(
        { sub: USER, isEmailConfirmed: true },
        { secret: SECRET, expiresIn: '1h' },
      );
  });

  afterAll(async () => {
    await app?.close();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });

  beforeEach(() => {
    delete process.env.URL_FETCH_ALLOWED_HOSTS;
    fetchedPaths = [];
    jest.clearAllMocks();
  });

  const linkManifest = (url: string, auth = true) => {
    const req = request(app.getHttpServer())
      .post('/link-manifest-group/manifest/link')
      .send({ url, idCreator: USER, rights: 'ADMIN' });
    return auth ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const linkMedia = (url: string, auth = true) => {
    const req = request(app.getHttpServer())
      .post('/link-media-group/media/link')
      .send({ url, idCreator: USER, user_group: { id: 7 } });
    return auth ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  const internalUrls = () => [
    `http://127.0.0.1:${port}/manifest.json`,
    `http://localhost:${port}/manifest.json`,
    `http://[::1]:${port}/manifest.json`,
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1:3306/',
    'http://db:3306/',
    'file:///etc/passwd',
  ];

  describe('POST /link-manifest-group/manifest/link', () => {
    it('needs a token', async () => {
      await linkManifest(
        `http://127.0.0.1:${port}/manifest.json`,
        false,
      ).expect(401);
      expect(fetchedPaths).toEqual([]);
    });

    it('refuses internal destinations with a generic message', async () => {
      for (const url of internalUrls()) {
        const res = await linkManifest(url).expect(400);
        expect(res.body.message).toBe(
          'Invalid IIIF manifest URL: it could not be fetched or is not JSON.',
        );
        expect(JSON.stringify(res.body)).not.toMatch(
          /ECONNREFUSED|private|127\.0\.0\.1|169\.254|ENOTFOUND/,
        );
      }
      expect(fetchedPaths).toEqual([]);
      expect(manifestService.create).not.toHaveBeenCalled();
    });

    it('refuses a redirect to an internal destination', async () => {
      process.env.URL_FETCH_ALLOWED_HOSTS = `127.0.0.1:${port}`;
      await linkManifest(`http://127.0.0.1:${port}/to-metadata`).expect(400);
      expect(manifestService.create).not.toHaveBeenCalled();
    });

    it('links a manifest from a host listed in URL_FETCH_ALLOWED_HOSTS', async () => {
      process.env.URL_FETCH_ALLOWED_HOSTS = `127.0.0.1:${port}`;
      await linkManifest(`http://127.0.0.1:${port}/manifest.json`).expect(201);
      expect(fetchedPaths).toEqual(['/manifest.json']);
      expect(manifestService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          url: `http://127.0.0.1:${port}/manifest.json`,
        }),
      );
    });
  });

  describe('POST /link-media-group/media/link', () => {
    it('needs a token', async () => {
      await linkMedia(`http://127.0.0.1:${port}/doc`, false).expect(401);
      expect(fetchedPaths).toEqual([]);
    });

    it('refuses internal destinations with a generic message', async () => {
      for (const url of internalUrls()) {
        const res = await linkMedia(url).expect(400);
        expect(JSON.stringify(res.body)).not.toMatch(
          /ECONNREFUSED|private|127\.0\.0\.1|169\.254|ENOTFOUND/,
        );
      }
      expect(fetchedPaths).toEqual([]);
      expect(mediaService.createMedia).not.toHaveBeenCalled();
    });

    it('links a media from a host listed in URL_FETCH_ALLOWED_HOSTS', async () => {
      process.env.URL_FETCH_ALLOWED_HOSTS = `127.0.0.1:${port}`;
      await linkMedia(`http://127.0.0.1:${port}/doc`).expect(201);
      expect(mediaService.createMedia).toHaveBeenCalledWith(
        expect.objectContaining({ url: `http://127.0.0.1:${port}/doc` }),
      );
    });
  });
});
