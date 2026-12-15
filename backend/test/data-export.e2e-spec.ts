import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { inflateRawSync } from 'zlib';
import request from 'supertest';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { Manifest } from '../src/BaseEntities/manifest/entities/manifest.entity';
import { Media } from '../src/BaseEntities/media/entities/media.entity';
import { AnnotationPage } from '../src/BaseEntities/annotation-page/entities/annotation-page.entity';
import { Annotation } from '../src/BaseEntities/annotation/entities/annotation.entity';
import { Metadata } from '../src/BaseEntities/metadata/entities/metadata.entity';
import { MetadataFormat } from '../src/BaseEntities/metadata-format/entities/metadata-format.entity';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { TokenVersionModule } from '../src/token-version/token-version.module';
import { SubscriptionCheckModule } from '../src/subscription-check/subscription-check.module';
import { DataExportModule } from '../src/data-export/data-export.module';
import { manifestOrigin, mediaOrigin } from '../src/enum/origins';
import { mediaTypes } from '../src/enum/mediaTypes';
import { ObjectTypes } from '../src/enum/ObjectTypes';
import { User_UserGroupRights } from '../src/enum/rights';
import { UserGroupTypes } from '../src/enum/user-group-types';
import { UPLOAD_FOLDER } from '../src/utils/constants';

jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-export-'));
  return {
    ...jest.requireActual('../src/utils/constants'),
    UPLOAD_FOLDER: path.join(dir, 'upload'),
  };
});

/** The entries of a zip (stored or deflated), read from its central directory. */
function readZip(zip: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('Not a zip');
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i += 1) {
    const method = zip.readUInt16LE(at + 10);
    const compressed = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const dataStart =
      local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(dataStart, dataStart + compressed);
    entries.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/**
 * GET /users/me/export against a real MariaDB. Needs a throwaway database:
 *
 *   DB_HOST=127.0.0.1 E2E_DB_PORT=3436 DB_USER=mmu DB_PASS=mmu \
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- data-export --runInBand
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('data export (e2e, real DB)', () => {
  const SECRET = 'e2e-export-secret';
  const previousEnv = { ...process.env };
  let app: INestApplication;
  let db: DataSource;
  let jwt: JwtService;

  const write = (hash: string, name: string, content: string) => {
    fs.mkdirSync(path.join(UPLOAD_FOLDER, hash), { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_FOLDER, hash, name), content);
  };
  const newUser = async (name: string) => {
    const user = await db.getRepository(User).save({
      mail: `${name}@example.org`,
      name,
      password: 'secret-hash',
      isEmailConfirmed: true,
    } as Partial<User>);
    const token = await jwt.signAsync({
      sub: user.id,
      user: name,
      isEmailConfirmed: true,
      tv: 0,
    });
    return { user, token };
  };
  const download = (token: string) =>
    request(app.getHttpServer())
      .get('/users/me/export')
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [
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
        DataExportModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = moduleRef.get(DataSource);
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    process.env = previousEnv;
    await app?.close();
    fs.rmSync(path.dirname(UPLOAD_FOLDER), { recursive: true, force: true });
  });

  it('needs a login', async () => {
    await request(app.getHttpServer()).get('/users/me/export').expect(401);
  });

  it('zips what the user owns, with the files, and nothing else', async () => {
    const { user, token } = await newUser('ada');
    const { user: other } = await newUser('bob');

    const group = await db.getRepository(UserGroup).save({
      title: 'Thesis team',
      ownerId: user.id,
      type: UserGroupTypes.MULTI_USER,
    } as Partial<UserGroup>);
    await db.getRepository(LinkUserGroup).save({
      user: { id: user.id },
      user_group: { id: group.id },
      rights: User_UserGroupRights.ADMIN,
    } as Partial<LinkUserGroup>);

    const project = await db.getRepository(Project).save({
      title: 'Ma Thèse : chapitre 1',
      ownerId: user.id,
      userWorkspace: { windows: ['w1'] },
    } as Partial<Project>);
    await db.getRepository(Project).save({
      title: 'Not mine',
      ownerId: other.id,
    } as Partial<Project>);
    await db.getRepository(AnnotationPage).save({
      projectId: project.id,
      annotationPageId: 'https://example.org/page/1',
      content: { type: 'AnnotationPage', items: [] },
    } as Partial<AnnotationPage>);
    await db.getRepository(Annotation).save({
      projectId: project.id,
      annotationId: 'https://example.org/anno/1',
      annotationPageId: 'https://example.org/page/1',
      content: { type: 'Annotation', body: { value: 'hello' } },
    } as Partial<Annotation>);
    const format = await db.getRepository(MetadataFormat).save({
      title: 'Dublin Core',
      creatorId: user.id,
      metadata: [{ term: 'title' }],
    } as Partial<MetadataFormat>);
    await db.getRepository(Metadata).save({
      objectType: ObjectTypes.PROJECT,
      objectId: project.id,
      metadataFormat: format,
      metadata: { title: 'Chapitre 1' },
    } as Partial<Metadata>);

    await db.getRepository(Manifest).save([
      {
        title: 'Stored',
        description: 'd',
        idCreator: user.id,
        origin: manifestOrigin.CREATE,
        hash: 'man1',
        path: 'manifest.json',
      },
      {
        title: 'Linked',
        description: 'd',
        idCreator: user.id,
        origin: manifestOrigin.LINK,
        url: 'https://example.org/m.json',
      },
    ] as Partial<Manifest>[]);
    write('man1', 'manifest.json', '{"type":"Manifest"}');

    const media = db.getRepository(Media);
    const image = await media.save({
      idCreator: user.id,
      title: 'photo.jpg',
      description: 'd',
      mediaTypes: mediaTypes.IMAGE,
      origin: mediaOrigin.UPLOAD,
      hash: 'med1',
      path: 'photo.jpg',
    } as Partial<Media>);
    write('med1', 'photo.jpg', 'JPEGDATA');
    write('med1', 'thumbnail.webp', 'THUMB');
    // A link out of the folder must not be followed.
    write('secret', 'other.txt', 'NOT YOURS');
    fs.symlinkSync(
      path.join(UPLOAD_FOLDER, 'secret', 'other.txt'),
      path.join(UPLOAD_FOLDER, 'med1', 'link.txt'),
    );
    const trashed = await media.save({
      idCreator: user.id,
      title: 'gone.jpg',
      description: 'd',
      mediaTypes: mediaTypes.IMAGE,
      origin: mediaOrigin.UPLOAD,
      hash: 'med2',
      path: 'gone.jpg',
    } as Partial<Media>);
    write('med2', 'gone.jpg', 'TRASHED');
    await media.softDelete({ id: trashed.id });
    await media.save({
      idCreator: other.id,
      title: 'bob.jpg',
      description: 'd',
      mediaTypes: mediaTypes.IMAGE,
      origin: mediaOrigin.UPLOAD,
      hash: 'med3',
      path: 'bob.jpg',
    } as Partial<Media>);
    write('med3', 'bob.jpg', 'BOB');

    const res = await download(token).expect(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="mmu-export-\d{4}-\d{2}-\d{2}\.zip"$/,
    );
    const zip = readZip(res.body as Buffer);
    const names = [...zip.keys()].sort();
    const dir = `projects/${project.id}-ma-these-chapitre-1`;
    const mediaDir = `media/${image.id}-photo-jpg`;
    expect(names).toEqual(
      expect.arrayContaining([
        'README.txt',
        'account.json',
        'metadata-formats.json',
        `${dir}/project.json`,
        `${dir}/annotation-pages.json`,
        `${dir}/annotations.json`,
        `${dir}/metadata.json`,
        `${mediaDir}/media.json`,
        `${mediaDir}/files/photo.jpg`,
        `${mediaDir}/files/thumbnail.webp`,
      ]),
    );
    expect(names.filter((n) => n.startsWith('projects/'))).toHaveLength(4);
    expect(names.filter((n) => n.endsWith('/manifest.json'))).toHaveLength(3);
    expect(names.some((n) => n.includes('link.txt'))).toBe(false);
    expect(names.some((n) => n.includes('gone'))).toBe(false);
    expect(names.some((n) => n.includes('bob'))).toBe(false);

    const read = (name: string) => zip.get(name)!.toString('utf8');
    expect(read(`${mediaDir}/files/photo.jpg`)).toBe('JPEGDATA');
    expect(JSON.parse(read(`${dir}/project.json`))).toMatchObject({
      title: 'Ma Thèse : chapitre 1',
      userWorkspace: { windows: ['w1'] },
    });
    expect(JSON.parse(read(`${dir}/annotations.json`))).toEqual([
      expect.objectContaining({
        content: { type: 'Annotation', body: { value: 'hello' } },
      }),
    ]);
    expect(JSON.parse(read(`${dir}/metadata.json`))).toEqual([
      expect.objectContaining({ metadata: { title: 'Chapitre 1' } }),
    ]);
    const account = JSON.parse(read('account.json'));
    expect(account.account).toMatchObject({ mail: 'ada@example.org' });
    expect(account.groups).toEqual([
      expect.objectContaining({ title: 'Thesis team', rights: 'admin' }),
    ]);
    const all = [...zip.values()].map((b) => b.toString('utf8')).join('\n');
    expect(all).not.toContain('secret-hash');
    expect(all).not.toContain('NOT YOURS');
    expect(all).not.toContain('TRASHED');
  });

  it('exports an empty account', async () => {
    const { token } = await newUser('carol');
    const res = await download(token).expect(200);
    const zip = readZip(res.body as Buffer);
    expect([...zip.keys()].sort()).toEqual([
      'README.txt',
      'account.json',
      'metadata-formats.json',
    ]);
  });
});
