import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { UserManagementController } from '../src/user-management/user-management.controller';
import { UserManagementService } from '../src/user-management/user-management.service';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { Manifest } from '../src/BaseEntities/manifest/entities/manifest.entity';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { EmailServerService } from '../src/utils/email/email.service';
import { AuthService } from '../src/auth/auth.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { manifestOrigin, mediaOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';

/**
 * Admin users list and CSV export (`GET /user-management/users[/export]`)
 * against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- admin-users-list
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Controller, UsersService and SQL are real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('admin users list (e2e, real DB)', () => {
  const SECRET = 'e2e-admin-users-list-secret';
  const DAY = 24 * 60 * 60 * 1000;

  let app: INestApplication;
  let db: DataSource;
  let jwt: JwtService;
  const ids: Record<string, number> = {};

  const http = () => request(app.getHttpServer());
  const tokenFor = (id: number) =>
    jwt.sign({ sub: id, isEmailConfirmed: true }, { secret: SECRET });
  const asAdmin = (url: string) =>
    http()
      .get(url)
      .set('Authorization', `Bearer ${tokenFor(ids.admin)}`);
  const list = async (query: string) => {
    const res = await asAdmin(`/user-management/users?${query}`).expect(200);
    return res.body as {
      items: any[];
      total: number;
      page: number;
      pageSize: number;
    };
  };
  const names = (body: { items: any[] }) => body.items.map((u) => u.name);

  const addUser = async (name: string, extra: Partial<User> = {}) => {
    const user = await db.getRepository(User).save({
      mail: `${name}@example.org`,
      name,
      password: 'hash-not-used',
      isEmailConfirmed: true,
      termsValidatedAt: new Date(),
      lastConnectedAt: new Date(),
      ...extra,
    });
    ids[name] = user.id;
    return user;
  };
  const own = async (
    userId: number,
    counts: { projects?: number; manifests?: number; media?: number },
  ) => {
    for (let i = 0; i < (counts.projects ?? 0); i++) {
      await db.getRepository(Project).insert({ title: 'p', ownerId: userId });
    }
    for (let i = 0; i < (counts.manifests ?? 0); i++) {
      await db.getRepository(Manifest).insert({
        title: 'm',
        description: '',
        idCreator: userId,
        origin: manifestOrigin.LINK,
      });
    }
    for (let i = 0; i < (counts.media ?? 0); i++) {
      await db.getRepository(Media).insert({
        title: 'md',
        description: '',
        idCreator: userId,
        origin: mediaOrigin.LINK,
        mediaTypes: mediaTypes.IMAGE,
      });
    }
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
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
        TypeOrmModule.forFeature([User]),
      ],
      controllers: [UserManagementController],
      providers: [
        {
          provide: TokenVersionService,
          useValue: {
            checkToken: async () => undefined,
            revoke: async () => 1,
            forget: () => undefined,
          },
        },
        UsersService,
        { provide: UserManagementService, useValue: {} },
        { provide: EmailServerService, useValue: {} },
        { provide: AuthService, useValue: {} },
        {
          provide: SettingsService,
          useValue: {
            isAdmin: async (id: number) =>
              (await db.getRepository(User).findOneBy({ id }))?._isAdmin,
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));
    await app.init();
    db = moduleRef.get(DataSource);
    jwt = moduleRef.get(JwtService);

    await addUser('admin', { _isAdmin: true });
    await addUser('alice');
    await addUser('bob', { isEmailConfirmed: false });
    await addUser('carol', { termsValidatedAt: null, lastConnectedAt: null });
    await addUser('dave', {
      lastConnectedAt: new Date(Date.now() - 200 * DAY),
    });
    // Wildcards in a name must match only themselves.
    await addUser('per%cent_x');
    await addUser('=formula');
    await own(ids.alice, { projects: 3, manifests: 1, media: 2 });
    await own(ids.bob, { projects: 1, media: 5 });
    await own(ids.admin, { manifests: 2 });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('refuses the list and the export without a token (401) and to a non-admin (403)', async () => {
    await http().get('/user-management/users').expect(401);
    await http().get('/user-management/users/export').expect(401);
    for (const url of [
      '/user-management/users',
      '/user-management/users/export',
    ]) {
      await http()
        .get(url)
        .set('Authorization', `Bearer ${tokenFor(ids.alice)}`)
        .expect(403);
    }
  });

  it('returns a page with the total and what each user owns, without secrets', async () => {
    const body = await list('pageSize=3');
    expect(body.total).toBe(7);
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(3);
    expect(names(body)).toEqual(['admin', 'alice', 'bob']);
    const alice = body.items.find((u) => u.name === 'alice');
    expect(alice).toMatchObject({
      projectCount: 3,
      manifestCount: 1,
      mediaCount: 2,
    });
    for (const user of body.items) {
      expect(user.password).toBeUndefined();
      expect(user.resetToken).toBeUndefined();
    }
    expect(names(await list('pageSize=3&page=3'))).toEqual(['=formula']);
  });

  it('sorts by what users own, ties by id', async () => {
    const byMedia = await list('sort=mediaCount&order=desc&pageSize=3');
    expect(names(byMedia)).toEqual(['bob', 'alice', 'admin']);
    const byProjects = await list('sort=projectCount&order=desc&pageSize=2');
    expect(names(byProjects)).toEqual(['alice', 'bob']);
  });

  it('sorts by last login, unset dates first in ascending order', async () => {
    const body = await list('sort=lastConnectedAt&order=asc&pageSize=2');
    expect(names(body)).toEqual(['carol', 'dave']);
  });

  it('searches mail, name and id, with wildcards taken literally', async () => {
    expect(names(await list('search=ALI'))).toEqual(['alice']);
    expect(names(await list(`search=${ids.bob}`))).toEqual(['bob']);
    expect(names(await list('search=%25'))).toEqual(['per%cent_x']);
    expect(names(await list('search=_'))).toEqual(['per%cent_x']);
    expect((await list('search=nobody')).total).toBe(0);
  });

  it.each([
    ['admins', ['admin']],
    ['toValidate', ['bob', 'carol']],
    ['neverLoggedIn', ['carol']],
    ['inactive', ['dave']],
  ])('filters %s', async (filter, expected) => {
    const body = await list(`filter=${filter}`);
    expect(names(body)).toEqual(expected);
    expect(body.total).toBe(expected.length);
  });

  it('refuses an unknown sort with 400', async () => {
    await asAdmin('/user-management/users?sort=password').expect(400);
    await asAdmin('/user-management/users?sort=id&sort=mail').expect(400);
  });

  it('exports the matching users as CSV', async () => {
    const res = await asAdmin(
      '/user-management/users/export?filter=toValidate&sort=name',
    ).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toMatch(/^id,mail,name,admin,/);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('"bob@example.org"');
    expect(lines[1]).toContain('"5"');
    const all = await asAdmin('/user-management/users/export').expect(200);
    expect(all.text).toContain(`"'=formula@example.org"`);
  });
});
