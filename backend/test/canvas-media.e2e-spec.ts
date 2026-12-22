// jsdom (ESM) does not load under ts-jest; the HTML upload checks are not
// exercised here.
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({}));

import { noPlansModule } from '../src/plans/no-plans.testing';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { LinkManifestGroupController } from '../src/LinkModules/link-manifest-group/link-manifest-group.controller';
import { LinkManifestGroupService } from '../src/LinkModules/link-manifest-group/link-manifest-group.service';
import { LinkManifestGroup } from '../src/LinkModules/link-manifest-group/entities/link-manifest-group.entity';
import { ManifestService } from '../src/BaseEntities/manifest/manifest.service';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { ManifestGroupRights } from '../src/enum/rights';
import { globalValidationPipeOptions } from '../src/config/validation';

/**
 * POST /link-manifest-group/manifest/:id/canvas-media (canvas editor):
 * resolves media like the creation form, for users who may edit the
 * manifest. Real guard, JWT, controller and service; the rights lookup is
 * faked (no DB needed). A local HTTP server stands for an image host.
 */
describe('canvas media of a stored manifest (e2e)', () => {
  const SECRET = 'e2e-canvas-media-secret';
  const OWNER = 42;
  const READER = 43;
  const STRANGER = 44;
  let app: INestApplication;
  let tokens: Record<number, string>;
  let server: http.Server;
  let port: number;

  const rights: Record<number, ManifestGroupRights | undefined> = {
    [OWNER]: ManifestGroupRights.EDITOR,
    [READER]: ManifestGroupRights.READER,
  };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/page.jpg') {
        res.setHeader('content-type', 'image/jpeg');
        res.end();
      } else {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    port = (server.address() as AddressInfo).port;

    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [noPlansModule, JwtModule.register({})],
      controllers: [LinkManifestGroupController],
      providers: [
        {
          provide: TokenVersionService,
          useValue: {
            checkToken: async () => undefined,
            revoke: async () => 1,
            forget: () => undefined,
          },
        },
        LinkManifestGroupService,
        { provide: getRepositoryToken(LinkManifestGroup), useValue: {} },
        { provide: ManifestService, useValue: {} },
        { provide: UserGroupService, useValue: {} },
        { provide: LinkUserGroupService, useValue: {} },
        // Used by the upload interceptor of another route.
        { provide: SettingsService, useValue: { get: async () => 'false' } },
      ],
    }).compile();
    const service = moduleRef.get(LinkManifestGroupService);
    jest
      .spyOn(service, 'getHighestRightForManifest')
      .mockImplementation(async (userId: number) =>
        rights[userId]
          ? ({ rights: rights[userId] } as LinkManifestGroup)
          : (undefined as unknown as LinkManifestGroup),
      );
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    const jwt = moduleRef.get(JwtService);
    tokens = {};
    for (const sub of [OWNER, READER, STRANGER]) {
      tokens[sub] = await jwt.signAsync(
        { sub, isEmailConfirmed: true },
        { secret: SECRET, expiresIn: '1h' },
      );
    }
  });

  afterAll(async () => {
    await app?.close();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });

  beforeEach(() => {
    process.env.URL_FETCH_ALLOWED_HOSTS = '127.0.0.1';
  });

  afterEach(() => {
    delete process.env.URL_FETCH_ALLOWED_HOSTS;
  });

  const post = (body: unknown, user?: number, manifestId = '5') => {
    const req = request(app.getHttpServer())
      .post(`/link-manifest-group/manifest/${manifestId}/canvas-media`)
      .send(body as object);
    return user ? req.set('Authorization', `Bearer ${tokens[user]}`) : req;
  };
  const image = () => ({
    value: `http://127.0.0.1:${port}/page.jpg`,
    width: 400,
    height: 300,
    label: 'Recto',
  });

  it('refuses a request without a token (401)', async () => {
    await post({ media: [image()] }).expect(401);
  });

  it('refuses a user who cannot edit the manifest (403)', async () => {
    await post({ media: [image()] }, READER).expect(403);
    await post({ media: [image()] }, STRANGER).expect(403);
  });

  it('resolves an image for a user who can edit the manifest', async () => {
    const res = await post({ media: [image()] }, OWNER).expect(200);
    expect(res.body).toEqual([
      expect.objectContaining({
        kind: 'image',
        width: 400,
        height: 300,
        label: 'Recto',
        body: expect.objectContaining({
          id: `http://127.0.0.1:${port}/page.jpg`,
          type: 'Image',
          width: 400,
          height: 300,
        }),
      }),
    ]);
  });

  it('refuses malformed media (400)', async () => {
    await post({ media: [] }, OWNER).expect(400);
    await post({ media: [{ value: 'file:///etc/passwd' }] }, OWNER).expect(400);
    await post({ media: 'x' }, OWNER).expect(400);
    await post({ media: [image()] }, OWNER, 'abc').expect(400);
  });

  it('refuses a media that is neither an image nor a video (400)', async () => {
    await post(
      { media: [{ value: `http://127.0.0.1:${port}/missing` }] },
      OWNER,
    ).expect(400);
  });
});
