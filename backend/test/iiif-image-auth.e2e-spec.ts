import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { join } from 'path';
import request from 'supertest';
import { IiifImageAuthModule } from '../src/iiif-image-auth/iiif-image-auth.module';
import {
  createImageToken,
  verifyImageToken,
} from '../src/iiif-image-auth/image-token';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { Manifest } from '../src/BaseEntities/manifest/entities/manifest.entity';
import { mediaOrigin, manifestOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * Image tokens and the internal access check of the IIIF Image server,
 * against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- iiif-image-auth
 *
 * The schema of that database is dropped and recreated. Without the
 * variable the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('IIIF image access control (e2e, real DB)', () => {
  const JWT_SECRET = 'e2e-jwt-secret';
  const TOKEN_SECRET = 'e2e-image-token-secret';
  const INTERNAL_SECRET = 'e2e-internal-secret';
  const USER = 5;

  let app: INestApplication;
  let jwt: string;

  const http = () => request(app.getHttpServer());
  const access = (id: string, token?: string, secret = INTERNAL_SECRET) => {
    const req = http()
      .get('/internal/media-access')
      .query({ id })
      .set('X-Mmu-Internal-Secret', secret);
    if (token) req.set('X-Mmu-Image-Token', token);
    return req;
  };
  const imageToken = () => createImageToken(USER, TOKEN_SECRET).token;

  beforeAll(async () => {
    process.env.JWT_SECRET = JWT_SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
        noPlansModule,
        JwtModule.register({ global: true }),
        TypeOrmModule.forRoot({
          type: 'mariadb',
          host: process.env.DB_HOST ?? 'db',
          port: Number(process.env.E2E_DB_PORT ?? process.env.DB_PORT ?? 3306),
          username: process.env.DB_USER,
          password: process.env.DB_PASS,
          database: DATABASE,
          entities: [join(__dirname, '../src/**/*.entity.ts')],
          synchronize: true,
          dropSchema: true,
        }),
        IiifImageAuthModule,
        // AuthGuard needs token versions (revocation is covered by
        // token-revocation.e2e-spec.ts): a neutral fake, globally.
        {
          module: class FakeTokenVersionModule {},
          global: true,
          providers: [
            {
              provide: TokenVersionService,
              useValue: {
                checkToken: async () => undefined,
                revoke: async () => 1,
                forget: () => undefined,
              },
            },
          ],
          exports: [TokenVersionService],
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();

    const db = app.get(DataSource);
    await db.getRepository(Media).save({
      title: 'photo',
      description: '',
      hash: 'h1',
      path: 'photo one.jpg',
      origin: mediaOrigin.UPLOAD,
      mediaTypes: mediaTypes.IMAGE,
      idCreator: 1,
    });
    await db.getRepository(Manifest).save({
      title: 'manifest',
      description: '',
      hash: 'hm',
      path: 'manifest.json',
      origin: manifestOrigin.UPLOAD,
      idCreator: 1,
    });
    jwt = await app
      .get(JwtService)
      .signAsync({ sub: USER, isEmailConfirmed: true }, { secret: JWT_SECRET });
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    process.env.IIIF_IMAGE_TOKEN_SECRET = TOKEN_SECRET;
    process.env.IIIF_IMAGE_INTERNAL_SECRET = INTERNAL_SECRET;
  });

  describe('GET /media/image-token', () => {
    it('needs a logged-in user', async () => {
      await http().get('/media/image-token').expect(401);
      await http()
        .get('/media/image-token')
        .set('Authorization', 'Bearer not-a-jwt')
        .expect(401);
    });

    it('gives a token for that user', async () => {
      const res = await http()
        .get('/media/image-token')
        .set('Authorization', `Bearer ${jwt}`)
        .expect(200);
      expect(res.body.expiresIn).toBe(900);
      expect(verifyImageToken(res.body.token, TOKEN_SECRET)).toEqual({
        sub: USER,
        exp: res.body.expiresAt,
      });
      // The image token is not a REST API token.
      await http()
        .get('/media/image-token')
        .set('Authorization', `Bearer ${res.body.token}`)
        .expect(401);
    });

    it('is disabled without IIIF_IMAGE_TOKEN_SECRET', async () => {
      delete process.env.IIIF_IMAGE_TOKEN_SECRET;
      await http()
        .get('/media/image-token')
        .set('Authorization', `Bearer ${jwt}`)
        .expect(404);
    });
  });

  describe('GET /internal/media-access', () => {
    it('allows a valid token on an uploaded image, both separators', async () => {
      const token = imageToken();
      await access('h1/photo one.jpg', token).expect(200);
      await access('h1~photo one.jpg', token).expect(200);
      // Another file of the same upload folder, a manifest's folder.
      await access('h1/other.png', token).expect(200);
      await access('hm/image.jpg', token).expect(200);
    });

    it('answers 401 without, or with a bad, image token', async () => {
      await access('h1/photo one.jpg').expect(401);
      await access('h1/photo one.jpg', 'v1.e30.abc').expect(401);
      await access(
        'h1/photo one.jpg',
        createImageToken(USER, 'another-secret').token,
      ).expect(401);
      await access(
        'h1/photo one.jpg',
        createImageToken(USER, TOKEN_SECRET, Date.now() - 3600_000).token,
      ).expect(401);
      // A REST API JWT is not an image token.
      await access('h1/photo one.jpg', jwt).expect(401);
    });

    it('answers 404 for files that are not MMU uploads', async () => {
      const token = imageToken();
      await access('nohash/photo.jpg', token).expect(404);
      await access('../etc/passwd', token).expect(404);
      await access('h1/../../x.jpg', token).expect(404);
      await access('', token).expect(404);
    });

    it('refuses a wrong internal secret', async () => {
      await access('h1/photo one.jpg', imageToken(), 'wrong').expect(403);
      await http()
        .get('/internal/media-access')
        .query({ id: 'h1/photo one.jpg' })
        .set('X-Mmu-Image-Token', imageToken())
        .expect(403);
    });

    it('is not reachable through a reverse proxy', async () => {
      await access('h1/photo one.jpg', imageToken())
        .set('X-Forwarded-For', '203.0.113.1')
        .expect(404);
    });

    it('is disabled without IIIF_IMAGE_INTERNAL_SECRET', async () => {
      delete process.env.IIIF_IMAGE_INTERNAL_SECRET;
      await access('h1/photo one.jpg', imageToken()).expect(404);
      await access('h1/photo one.jpg', imageToken(), '').expect(404);
    });
  });
});
