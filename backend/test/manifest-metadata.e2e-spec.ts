// UPLOAD_FOLDER is absolute, fixed when the module loads: a temporary one.
jest.mock('../src/utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  return {
    ...jest.requireActual('../src/utils/constants'),
    UPLOAD_FOLDER: fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-e2e-metadata-')),
  };
});

import * as fs from 'fs';
import * as path from 'path';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { globalValidationPipeOptions } from '../src/config/validation';
import { MetadataController } from '../src/BaseEntities/metadata/metadata.controller';
import { MetadataService } from '../src/BaseEntities/metadata/metadata.service';
import { MetadataAccessService } from '../src/BaseEntities/metadata/metadata-access.service';
import { ManifestMetadataWriter } from '../src/BaseEntities/metadata/manifest-metadata-writer.service';
import { Metadata } from '../src/BaseEntities/metadata/entities/metadata.entity';
import { Manifest } from '../src/BaseEntities/manifest/entities/manifest.entity';
import { LinkMetadataFormatGroupService } from '../src/LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { LinkManifestGroupService } from '../src/LinkModules/link-manifest-group/link-manifest-group.service';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { UPLOAD_FOLDER } from '../src/utils/constants';
import { validateManifest } from '../src/utils/iiif-validation/manifest-validator';
import { dublinCoreSample } from '../src/utils/metadataSample/dublinCoreSample';

/**
 * Metadata saved in MMU (POST /metadata) is written into the `metadata` of
 * the manifests MMU hosts; linked manifests, media and projects are left
 * alone. Real guard, JWT, controller, metadata service and file writer;
 * the database layer is faked (no DB needed), files go to a temporary
 * upload folder.
 */
describe('manifest metadata (e2e)', () => {
  const SECRET = 'e2e-manifest-metadata-secret';
  const OWNER = 42;
  const OTHER = 43;
  const HOSTED = 5;
  const LINKED = 6;
  let app: INestApplication;
  let ownerToken: string;
  let otherToken: string;

  const manifests: Record<number, Partial<Manifest>> = {
    [HOSTED]: {
      id: HOSTED,
      origin: 'upload' as any,
      hash: 'h1',
      path: 'm.json',
    },
    [LINKED]: {
      id: LINKED,
      origin: 'link' as any,
      hash: null as any,
      path: 'https://elsewhere.example.org/m.json',
      url: 'https://elsewhere.example.org/m.json',
    },
  };
  const format = { id: 1, title: 'Dublin Core', metadata: dublinCoreSample };

  /** Metadata rows by objectType/objectId/format. */
  const rows = new Map<string, any>();
  const key = (type: string, id: number, formatId: number) =>
    `${type}/${Number(id)}/${formatId}`;
  const metadataRepository = {
    create: jest.fn((x) => x),
    findOne: jest.fn(
      async ({ where }) =>
        rows.get(
          key(where.objectType, where.objectId, where.metadataFormat.id),
        ) ?? null,
    ),
    upsert: jest.fn(async (row) => {
      rows.set(key(row.objectType, row.objectId, row.metadataFormat.id), row);
      return { identifiers: [{ id: 1 }], generatedMaps: [], raw: {} };
    }),
    find: jest.fn(async () => []),
  };
  const manifestRepository = {
    findOne: jest.fn(async ({ where }) => manifests[where.id] ?? null),
  };

  const hostedFile = path.join(UPLOAD_FOLDER, 'h1', 'm.json');
  const hosted = {
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id: 'https://files.example.org/h1/m.json',
    type: 'Manifest',
    label: { en: ['Codex'] },
    summary: { en: ['Its own summary'] },
    metadata: [{ label: { en: ['Shelfmark'] }, value: { en: ['MS 12'] } }],
    items: [
      {
        id: 'https://files.example.org/h1/m.json/canvas/1',
        type: 'Canvas',
        width: 100,
        height: 80,
        items: [
          {
            id: 'https://files.example.org/h1/m.json/canvas/1/page/1',
            type: 'AnnotationPage',
            items: [
              {
                id: 'https://files.example.org/h1/m.json/canvas/1/anno/1',
                type: 'Annotation',
                motivation: 'painting',
                target: 'https://files.example.org/h1/m.json/canvas/1',
                body: { id: 'https://files.example.org/p.jpg', type: 'Image' },
              },
            ],
          },
        ],
      },
    ],
  };
  const original = `${JSON.stringify(hosted, null, 2)}\n`;

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({})],
      controllers: [MetadataController],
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
        MetadataService,
        MetadataAccessService,
        ManifestMetadataWriter,
        { provide: getRepositoryToken(Metadata), useValue: metadataRepository },
        { provide: getRepositoryToken(Manifest), useValue: manifestRepository },
        {
          provide: LinkMetadataFormatGroupService,
          useValue: { findMetadataFormatWithTitle: async () => format },
        },
        // The owner may edit both manifests; the other user neither.
        {
          provide: LinkManifestGroupService,
          useValue: {
            checkPolicies: async (_action, userId, _id, callback) =>
              userId === OWNER ? callback() : undefined,
          },
        },
      ],
    }).compile();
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
  });

  beforeEach(() => {
    rows.clear();
    jest.clearAllMocks();
    fs.mkdirSync(path.dirname(hostedFile), { recursive: true });
    fs.writeFileSync(hostedFile, original);
  });

  const save = (objectId: number, metadata: object, token = ownerToken) =>
    request(app.getHttpServer())
      .post('/metadata')
      .set('Authorization', `Bearer ${token}`)
      .send({
        objectTypes: 'manifest',
        objectId,
        metadataFormatTitle: 'Dublin Core',
        metadata,
        ownerId: OWNER,
      });
  const stored = () => JSON.parse(fs.readFileSync(hostedFile, 'utf8'));
  const entry = (label: string, value: string) => ({
    label: { none: [label] },
    value: { none: [value] },
  });

  it('writes the saved metadata into the hosted manifest, nothing else', async () => {
    await save(HOSTED, {
      title: 'Codex Xolotl',
      creator: 'Tlotzin',
      date: '',
      accessrights: 'Open',
    }).expect(201);

    const { metadata, ...rest } = stored();
    const { metadata: own, ...hostedRest } = hosted;
    expect(rest).toEqual(hostedRest);
    expect(metadata).toEqual([
      ...own,
      entry('Title', 'Codex Xolotl'),
      entry('Creator', 'Tlotzin'),
      entry('Access Rights', 'Open'),
    ]);
    expect(validateManifest(stored()).issues).toEqual(
      validateManifest(hosted).issues,
    );
  });

  it('replaces a changed value and removes an emptied one on the next save', async () => {
    await save(HOSTED, { title: 'Codex', creator: 'Tlotzin' }).expect(201);
    await save(HOSTED, { title: 'Codex Xolotl', creator: '' }).expect(201);
    expect(stored().metadata).toEqual([
      ...hosted.metadata,
      entry('Title', 'Codex Xolotl'),
    ]);
    // Saving the same values again leaves the file as it is.
    const before = fs.readFileSync(hostedFile, 'utf8');
    await save(HOSTED, { title: 'Codex Xolotl', creator: '' }).expect(201);
    expect(fs.readFileSync(hostedFile, 'utf8')).toBe(before);
  });

  it('never touches a linked manifest', async () => {
    await save(LINKED, { title: 'Linked' }).expect(201);
    expect(metadataRepository.upsert).toHaveBeenCalled();
    expect(fs.readFileSync(hostedFile, 'utf8')).toBe(original);
  });

  it('saves the metadata even when the file cannot be read', async () => {
    fs.rmSync(hostedFile);
    await save(HOSTED, { title: 'Codex' }).expect(201);
    expect(metadataRepository.upsert).toHaveBeenCalled();
  });

  it('refuses users without rights, and writes nothing', async () => {
    await save(HOSTED, { title: 'Hacked' }, otherToken).expect(403);
    await request(app.getHttpServer())
      .post('/metadata')
      .send({ objectTypes: 'manifest', objectId: HOSTED })
      .expect(401);
    expect(fs.readFileSync(hostedFile, 'utf8')).toBe(original);
  });
});
