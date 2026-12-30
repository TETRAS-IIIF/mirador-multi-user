import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as path from 'path';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { LinkUserGroupController } from '../src/LinkModules/link-user-group/link-user-group.controller';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { UsersService } from '../src/BaseEntities/users/users.service';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { Manifest } from '../src/BaseEntities/manifest/entities/manifest.entity';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { EmailServerService } from '../src/utils/email/email.service';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { SettingKeys } from '../src/BaseEntities/setting/utils.setting';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { manifestOrigin, mediaOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';

/**
 * Admin users list (`GET /link-user-group/users`) with what each user owns,
 * against a real MariaDB:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- admin-user-counts
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped. Mail, metadata formats and settings are mocked;
 * controller, user services and SQL are real.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('admin users list with content counts (e2e, real DB)', () => {
  const SECRET = 'e2e-admin-user-counts-secret';

  let app: INestApplication;
  let db: DataSource;
  let jwt: JwtService;
  let admin: User;
  let owner: User;
  let empty: User;

  const http = () => request(app.getHttpServer());
  const tokenFor = (user: User) =>
    jwt.sign({ sub: user.id, isEmailConfirmed: true }, { secret: SECRET });

  const signUp = async (name: string) => {
    await http()
      .post('/link-user-group/user')
      .send({
        mail: `${name}@example.org`,
        name,
        password: 'correct-horse-battery',
        preferredLanguage: 'en',
      })
      .expect(201);
    const user = await db
      .getRepository(User)
      .findOneBy({ mail: `${name}@example.org` });
    await db.getRepository(User).update(user.id, { isEmailConfirmed: true });
    return user;
  };

  const addProject = (ownerId: number) =>
    db.getRepository(Project).insert({ title: 'p', ownerId });
  const addManifest = (idCreator: number) =>
    db.getRepository(Manifest).insert({
      title: 'm',
      description: '',
      idCreator,
      origin: manifestOrigin.LINK,
    });
  const addMedia = (idCreator: number) =>
    db.getRepository(Media).insert({
      title: 'md',
      description: '',
      idCreator,
      origin: mediaOrigin.LINK,
      mediaTypes: mediaTypes.IMAGE,
    });

  beforeAll(async () => {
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
        TypeOrmModule.forFeature([User, UserGroup, LinkUserGroup]),
      ],
      controllers: [LinkUserGroupController],
      providers: [
        {
          provide: TokenVersionService,
          useValue: {
            checkToken: async () => undefined,
            revoke: async () => 1,
            forget: () => undefined,
          },
        },
        LinkUserGroupService,
        UsersService,
        UserGroupService,
        {
          provide: EmailServerService,
          useValue: { sendConfirmationEmail: jest.fn(), sendMail: jest.fn() },
        },
        {
          provide: LinkMetadataFormatGroupService,
          useValue: { createMetadataFormat: jest.fn() },
        },
        {
          provide: SettingsService,
          useValue: {
            get: async (key: string) =>
              ({
                [SettingKeys.ALLOW_NEW_USER]: 'true',
                [SettingKeys.CLASSIC_AUTHENTICATION]: 'true',
                [SettingKeys.BUSINESS_ALERT_ACTIVATED]: 'false',
              })[key] ?? null,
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

    admin = await signUp('admin');
    await db.getRepository(User).update(admin.id, { _isAdmin: true });
    owner = await signUp('owner');
    empty = await signUp('empty');

    await addProject(owner.id);
    await addProject(owner.id);
    await addProject(admin.id);
    await addManifest(owner.id);
    await addMedia(owner.id);
    await addMedia(owner.id);
    await addMedia(owner.id);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('gives the admin the projects, manifests and media each user owns', async () => {
    const res = await http()
      .get('/link-user-group/users')
      .set('Authorization', `Bearer ${tokenFor(admin)}`)
      .expect(200);

    const counts = Object.fromEntries(
      res.body.map((u: any) => [
        u.id,
        {
          projectCount: u.projectCount,
          manifestCount: u.manifestCount,
          mediaCount: u.mediaCount,
        },
      ]),
    );
    expect(counts).toEqual({
      [admin.id]: { projectCount: 1, manifestCount: 0, mediaCount: 0 },
      [owner.id]: { projectCount: 2, manifestCount: 1, mediaCount: 3 },
      [empty.id]: { projectCount: 0, manifestCount: 0, mediaCount: 0 },
    });
    for (const user of res.body) {
      expect(user.password).toBeUndefined();
      expect(user.resetToken).toBeUndefined();
    }
  });

  it('refuses the list to a user who is not admin', async () => {
    const res = await http()
      .get('/link-user-group/users')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(403);
  });

  it('refuses the list without a token', async () => {
    await http().get('/link-user-group/users').expect(401);
  });
});
