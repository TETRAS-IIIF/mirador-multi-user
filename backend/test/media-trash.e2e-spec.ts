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
import { LinkMediaGroupController } from '../src/LinkModules/link-media-group/link-media-group.controller';
import { LinkMediaGroupService } from '../src/LinkModules/link-media-group/link-media-group.service';
import { LinkMediaGroup } from '../src/LinkModules/link-media-group/entities/link-media-group.entity';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { MediaService } from '../src/BaseEntities/media/media.service';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { UserGroupService } from '../src/BaseEntities/user-group/user-group.service';
import { LinkUserGroupService } from '../src/LinkModules/link-user-group/link-user-group.service';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { MediaGroupRights, User_UserGroupRights } from '../src/enum/rights';
import { MediaController } from '../src/BaseEntities/media/media.controller';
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
 * Media trash (soft delete, restore, purge) against a real MariaDB. Needs a
 * throwaway database:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- media-trash
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('media trash (e2e, real DB)', () => {
  const SECRET = 'e2e-media-trash-secret';
  const OWNER = 30;
  const READER = 31;
  const OUTSIDER = 32;
  const HASH = 'trashhash1';

  let app: INestApplication;
  let db: DataSource;
  let service: LinkMediaGroupService;
  let tokens: Record<number, string>;
  let cwd: string;
  let workDir: string;
  let personalGroups: Record<number, UserGroup>;
  let media: Media;

  const http = () => request(app.getHttpServer());
  const as = (user: number, req: request.Test) =>
    req.set('Authorization', `Bearer ${tokens[user]}`);
  const file = () => path.join(workDir, 'upload', HASH, 'photo.txt');
  const del = () => http().delete(`/link-media-group/media/${media.id}`);
  const restore = () =>
    http().post(`/link-media-group/media/${media.id}/restore`);
  const listedFor = async (user: number) => {
    const res = await as(user, http().get('/link-media-group/medias')).expect(
      200,
    );
    return res.body.map((m: Media) => m.id);
  };
  const row = () =>
    db.getRepository(Media).findOne({
      where: { id: media.id },
      withDeleted: true,
    });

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
      controllers: [LinkMediaGroupController, MediaController],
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
        MediaService,
        {
          provide: UserGroupService,
          useValue: {
            findUserPersonalGroup: async (userId: number) =>
              personalGroups[userId],
          },
        },
        {
          provide: LinkUserGroupService,
          useValue: {
            // Each user sees the media of their personal group.
            findALlGroupsForUser: async (userId: number) => [
              personalGroups[userId],
            ],
            // Search: each user is the admin of their personal group.
            getHighestRightForGroup: async (groupId: number, userId: number) =>
              personalGroups[userId]?.id === Number(groupId)
                ? {
                    rights: User_UserGroupRights.ADMIN,
                    user_group: personalGroups[userId],
                  }
                : null,
          },
        },
        { provide: SettingsService, useValue: { get: async () => null } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = moduleRef.get(DataSource);
    service = moduleRef.get(LinkMediaGroupService);

    const groups = db.getRepository(UserGroup);
    personalGroups = {};
    for (const id of [OWNER, READER, OUTSIDER]) {
      personalGroups[id] = await groups.save({
        title: `user ${id}`,
        ownerId: id,
        type: UserGroupTypes.PERSONAL,
      });
    }

    const jwt = moduleRef.get(JwtService);
    tokens = {};
    for (const id of [OWNER, READER, OUTSIDER]) {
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
    await db.query('DELETE FROM link_media_group');
    await db.query('DELETE FROM media');
    fs.rmSync(path.join(workDir, 'upload'), { recursive: true, force: true });

    media = await db.getRepository(Media).save({
      title: 'photo.txt',
      description: 'photo',
      path: 'photo.txt',
      hash: HASH,
      origin: mediaOrigin.UPLOAD,
      mediaTypes: mediaTypes.OTHER,
      idCreator: OWNER,
    });
    const links = db.getRepository(LinkMediaGroup);
    for (const [user, rights] of [
      [OWNER, MediaGroupRights.ADMIN],
      [READER, MediaGroupRights.READER],
    ] as const) {
      await links.save({ rights, media, user_group: personalGroups[user] });
    }
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), 'content');
  });

  describe('delete', () => {
    it('refuses a request without a token (401)', async () => {
      await del().expect(401);
      expect((await row())!.deletedAt).toBeNull();
    });

    it('refuses another user and a reader (403)', async () => {
      await as(OUTSIDER, del()).expect(403);
      await as(READER, del()).expect(403);
      expect((await row())!.deletedAt).toBeNull();
    });

    it('moves the media to the trash: hidden everywhere, file kept', async () => {
      await as(OWNER, del()).expect(200);

      expect((await row())!.deletedAt).toBeInstanceOf(Date);
      expect(fs.existsSync(file())).toBe(true);
      expect(await listedFor(OWNER)).not.toContain(media.id);
      expect(await listedFor(READER)).not.toContain(media.id);
      await as(OWNER, http().get(`/link-media-group/media/${media.id}`)).expect(
        403,
      );
      const search = await as(
        OWNER,
        http().get(
          `/media/search/${personalGroups[OWNER].id}/${encodeURIComponent('photo')}`,
        ),
      ).expect(200);
      expect(search.body).toEqual([]);
      // Editing or sharing it is refused while it is in the trash.
      await as(
        OWNER,
        http()
          .patch('/link-media-group/media')
          .send({ id: media.id, title: 'x' }),
      ).expect(403);
    });
  });

  describe('restore', () => {
    beforeEach(async () => {
      await as(OWNER, del()).expect(200);
    });

    it('refuses a request without a token (401)', async () => {
      await restore().expect(401);
      expect((await row())!.deletedAt).not.toBeNull();
    });

    it('refuses another user and a reader (403)', async () => {
      await as(OUTSIDER, restore()).expect(403);
      await as(READER, restore()).expect(403);
      expect((await row())!.deletedAt).not.toBeNull();
    });

    it('brings the media back for everyone it was shared with', async () => {
      const res = await as(OWNER, restore()).expect(200);
      expect(res.body.id).toBe(media.id);
      expect((await row())!.deletedAt).toBeNull();
      expect(await listedFor(OWNER)).toContain(media.id);
      expect(await listedFor(READER)).toContain(media.id);
    });

    it('answers 403 for an unknown media', async () => {
      await as(
        OWNER,
        http().post('/link-media-group/media/999999/restore'),
      ).expect(403);
    });
  });

  describe('purge', () => {
    it('removes the row and the file once the delay is over', async () => {
      await as(OWNER, del()).expect(200);
      await db.query(
        'UPDATE media SET deletedAt = NOW() - INTERVAL 40 DAY WHERE id = ?',
        [media.id],
      );

      expect(await service.purgeTrash(30)).toBe(1);

      expect(await row()).toBeNull();
      expect(fs.existsSync(file())).toBe(false);
      expect(await db.getRepository(LinkMediaGroup).count()).toBe(0);
    });

    it('keeps media deleted recently and media not deleted', async () => {
      const other = await db.getRepository(Media).save({
        title: 'kept.txt',
        description: 'kept',
        path: 'kept.txt',
        hash: 'keptkept',
        origin: mediaOrigin.UPLOAD,
        mediaTypes: mediaTypes.OTHER,
        idCreator: OWNER,
      });
      await as(OWNER, del()).expect(200);

      expect(await service.purgeTrash(30)).toBe(0);

      expect(await row()).not.toBeNull();
      expect(fs.existsSync(file())).toBe(true);
      expect(
        await db.getRepository(Media).findOneBy({ id: other.id }),
      ).not.toBeNull();
    });
  });
});
