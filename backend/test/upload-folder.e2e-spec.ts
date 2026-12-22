import { noPlansModule } from '../src/plans/no-plans.testing';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import request from 'supertest';
import sharp from 'sharp';
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { LinkMediaGroupController } from '../src/LinkModules/link-media-group/link-media-group.controller';
import { LinkMediaGroupService } from '../src/LinkModules/link-media-group/link-media-group.service';
import { LinkMediaGroup } from '../src/LinkModules/link-media-group/entities/link-media-group.entity';
import { MediaService } from '../src/BaseEntities/media/media.service';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { UserGroupTypes } from '../src/enum/user-group-types';
import { UPLOAD_FOLDER } from '../src/utils/constants';
import { TokenVersionService } from '../src/token-version/token-version.service';

/**
 * Upload then delete a media through the HTTP routes, against a real
 * MariaDB and a temporary UPLOAD_FOLDER. Needs a throwaway database:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- upload-folder
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped.
 */
jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  return {
    ...jest.requireActual('../src/utils/constants'),
    UPLOAD_FOLDER: fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-upload-e2e-')),
  };
});

// jsdom (HTML uploads only) is ESM, which this Jest setup cannot load.
jest.mock('../src/utils/Custom_pipes/htmlFileTreatment', () => ({
  isHtmlFile: () => false,
  postTreatmentOfHtmlFile: (html: string) => html,
}));

const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('upload folder (e2e, real DB)', () => {
  const SECRET = 'e2e-upload-secret';
  const OWNER = 20;
  const OTHER = 21;

  let app: INestApplication;
  let group: UserGroup;
  let tokens: Record<number, string>;

  const http = () => request(app.getHttpServer());
  const as = (user: number, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[user]}`);

  const upload = async () => {
    const png = await sharp({
      create: {
        width: 4,
        height: 4,
        channels: 3,
        background: { r: 255, g: 0, b: 0 },
      },
    })
      .png()
      .toBuffer();
    const res = await as(
      OWNER,
      http()
        .post('/link-media-group/media/upload')
        .field('idCreator', String(OWNER))
        .field('user_group', JSON.stringify(group))
        .attach('file', png, {
          filename: 'red.png',
          contentType: 'image/png',
        }),
    ).expect(201);
    return res.body.media as Media;
  };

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
          entities: [join(__dirname, '..', 'src', '**', '*.entity.ts')],
          synchronize: true,
          dropSchema: true,
        }),
        TypeOrmModule.forFeature([LinkMediaGroup, Media, UserGroup]),
      ],
      controllers: [LinkMediaGroupController],
      providers: [
        LinkMediaGroupService,
        MediaService,
        UserGroupService,
        {
          provide: LinkUserGroupService,
          // The uploader administers every group (rights checks pass).
          useValue: {
            findALlGroupsForUser: async () => [],
            getHighestRightForGroup: async (groupId: number) => ({
              rights: 'admin',
              user_group: { id: groupId },
            }),
            findUserPersonalGroup: async () => group,
          },
        },
        // Token revocation is covered by token-revocation.e2e-spec.ts.
        {
          provide: TokenVersionService,
          useValue: {
            checkToken: async () => undefined,
            revoke: async () => 1,
            forget: () => undefined,
          },
        },
        { provide: SettingsService, useValue: { get: async () => null } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();

    const groups = moduleRef.get(DataSource).getRepository(UserGroup);
    group = await groups.save({
      title: 'owner',
      ownerId: OWNER,
      type: UserGroupTypes.PERSONAL,
    });
    await groups.save({
      title: 'other',
      ownerId: OTHER,
      type: UserGroupTypes.PERSONAL,
    });

    const jwt = moduleRef.get(JwtService);
    tokens = {};
    for (const id of [OWNER, OTHER]) {
      tokens[id] = await jwt.signAsync(
        { sub: id, user: `u${id}`, isEmailConfirmed: true },
        { secret: SECRET },
      );
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it('stores the upload and its thumbnail in UPLOAD_FOLDER/<hash>', async () => {
    const media = await upload();
    expect(readdirSync(join(UPLOAD_FOLDER, media.hash)).sort()).toEqual([
      'red.png',
      'thumbnail.webp',
    ]);
  });

  it('deleting the media keeps its folder until the purge removes it', async () => {
    const media = await upload();
    const folder = join(UPLOAD_FOLDER, media.hash);
    expect(existsSync(folder)).toBe(true);

    await http().delete(`/link-media-group/media/${media.id}`).expect(401);
    // Another user is refused, and the folder stays.
    await as(
      OTHER,
      http().delete(`/link-media-group/media/${media.id}`),
    ).expect(403);
    expect(existsSync(folder)).toBe(true);

    await as(
      OWNER,
      http().delete(`/link-media-group/media/${media.id}`),
    ).expect(200);
    // In the trash: the file stays served until the purge.
    expect(existsSync(folder)).toBe(true);

    await app.get(LinkMediaGroupService).purgeTrash(0);
    expect(existsSync(folder)).toBe(false);
  });
});
