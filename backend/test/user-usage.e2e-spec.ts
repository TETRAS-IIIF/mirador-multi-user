import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import request from 'supertest';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { Manifest } from '../src/BaseEntities/manifest/entities/manifest.entity';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { UserUsageController } from '../src/BaseEntities/users/user-usage.controller';
import { UserUsageService } from '../src/BaseEntities/users/user-usage.service';
import { TokenVersionModule } from '../src/token-version/token-version.module';
import { SubscriptionCheckModule } from '../src/subscription-check/subscription-check.module';
import { manifestOrigin, mediaOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';
import { UPLOAD_FOLDER } from '../src/utils/constants';

jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-usage-'));
  return {
    ...jest.requireActual('../src/utils/constants'),
    UPLOAD_FOLDER: path.join(dir, 'upload'),
  };
});

/**
 * GET /users/me/usage against a real MariaDB. Needs a throwaway database:
 *
 *   DB_HOST=127.0.0.1 E2E_DB_PORT=3436 DB_USER=mmu DB_PASS=mmu \
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- user-usage --runInBand
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('user usage (e2e, real DB)', () => {
  const SECRET = 'e2e-usage-secret';
  let saved: string | undefined;
  let app: INestApplication;
  let db: DataSource;
  let jwt: JwtService;

  const writeFile = (hash: string, name: string, bytes: number) => {
    fs.mkdirSync(path.join(UPLOAD_FOLDER, hash), { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_FOLDER, hash, name), Buffer.alloc(bytes));
  };

  const newUser = async (name: string) => {
    const user = await db.getRepository(User).save({
      mail: `${name}@example.org`,
      name,
      password: 'unused',
      isEmailConfirmed: true,
      preferredLanguage: null,
    } as Partial<User>);
    const token = await jwt.signAsync({
      sub: user.id,
      user: name,
      isEmailConfirmed: true,
      tv: 0,
    });
    return { user, token };
  };

  const media = (idCreator: number, extra: Partial<Media>) =>
    db.getRepository(Media).save({
      idCreator,
      title: 'm',
      description: 'd',
      mediaTypes: mediaTypes.IMAGE,
      origin: mediaOrigin.UPLOAD,
      ...extra,
    } as Partial<Media>);

  beforeAll(async () => {
    saved = process.env.JWT_SECRET;
    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
        noPlansModule,
        JwtModule.register({ global: true, secret: SECRET }),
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
        TokenVersionModule,
        SubscriptionCheckModule,
      ],
      controllers: [UserUsageController],
      providers: [UserUsageService],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = moduleRef.get(DataSource);
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app?.close();
    fs.rmSync(path.dirname(UPLOAD_FOLDER), { recursive: true, force: true });
    if (saved === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = saved;
  });

  it('needs a login', async () => {
    await request(app.getHttpServer()).get('/users/me/usage').expect(401);
  });

  it("counts what the user owns and the disk its files take, no one else's", async () => {
    const { user, token } = await newUser('ada');
    const { user: other } = await newUser('bob');

    await db.getRepository(Project).save([
      { title: 'p1', ownerId: user.id },
      { title: 'p2', ownerId: user.id },
      { title: 'theirs', ownerId: other.id },
    ] as Partial<Project>[]);
    await db.getRepository(Manifest).save([
      {
        title: 'stored',
        description: 'd',
        idCreator: user.id,
        origin: manifestOrigin.CREATE,
        hash: 'man1',
        path: 'manifest.json',
      },
      {
        title: 'linked',
        description: 'd',
        idCreator: user.id,
        origin: manifestOrigin.LINK,
        url: 'https://example.org/m.json',
      },
    ] as Partial<Manifest>[]);
    writeFile('man1', 'manifest.json', 300);

    await media(user.id, { hash: 'med1', path: 'a.jpg' });
    writeFile('med1', 'a.jpg', 1000);
    writeFile('med1', 'thumbnail.webp', 50);
    const trashed = await media(user.id, { hash: 'med2', path: 'b.jpg' });
    writeFile('med2', 'b.jpg', 2000);
    await db.getRepository(Media).softDelete({ id: trashed.id });
    await media(user.id, {
      origin: mediaOrigin.LINK,
      url: 'https://example.org/x.jpg',
    });
    // Bob's media and file are not counted for Ada.
    await media(other.id, { hash: 'med3', path: 'c.jpg' });
    writeFile('med3', 'c.jpg', 5000);
    // A media whose folder is gone: 0 bytes, no error.
    await media(user.id, { hash: 'gone', path: 'gone.jpg' });

    const res = await request(app.getHttpServer())
      .get('/users/me/usage')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({
      projects: 2,
      manifests: 2,
      media: 3,
      mediaInTrash: 1,
      storageBytes: 300 + 1000 + 50 + 2000,
      limits: {
        projects: null,
        manifests: null,
        media: null,
        storageBytes: null,
      },
    });
    expect(Date.parse(res.body.computedAt)).not.toBeNaN();
  });
});
