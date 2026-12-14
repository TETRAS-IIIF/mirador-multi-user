import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { BadRequestException } from '@nestjs/common';
import {
  checkMetadataValues,
  formatTerms,
  MetadataService,
} from './metadata.service';
import { ObjectTypes } from '../../enum/ObjectTypes';
import { Metadata } from './entities/metadata.entity';
import { LinkMetadataFormatGroupService } from '../../LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { ManifestMetadataWriter } from './manifest-metadata-writer.service';

describe('MetadataService', () => {
  let service: MetadataService;
  let repo: Partial<jest.Mocked<Repository<Metadata>>>;
  let formats: Partial<jest.Mocked<LinkMetadataFormatGroupService>>;
  let writer: { write: jest.Mock };

  beforeEach(async () => {
    const repoMock: Partial<jest.Mocked<Repository<Metadata>>> = {
      create: jest.fn(),
      upsert: jest.fn(),
      find: jest.fn(),
      findOne: jest.fn(),
    };

    const linkMetadataFormatGroupMock: Partial<
      jest.Mocked<LinkMetadataFormatGroupService>
    > = {
      findMetadataFormatWithTitle: jest.fn(),
      getMetadataFormatForUser: jest.fn(),
    };

    writer = { write: jest.fn(async () => ({ status: 'written' })) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MetadataService,
        {
          provide: getRepositoryToken(Metadata),
          useValue: repoMock,
        },
        {
          provide: LinkMetadataFormatGroupService,
          useValue: linkMetadataFormatGroupMock,
        },
        { provide: ManifestMetadataWriter, useValue: writer },
      ],
    }).compile();

    service = module.get<MetadataService>(MetadataService);
    repo = repoMock;
    formats = linkMetadataFormatGroupMock;
  });

  const dublinCore = {
    id: 1,
    title: 'Dublin Core',
    metadata: [{ term: 'title' }, { term: 'extent' }, { term: 'spatial' }],
  };
  const dto = (metadata: unknown) => ({
    objectTypes: ObjectTypes.MANIFEST,
    objectId: 7,
    metadataFormatTitle: 'Dublin Core',
    metadata,
    ownerId: 3,
  });

  it('saves the whole metadata object: a term left out is removed', async () => {
    formats.findMetadataFormatWithTitle.mockResolvedValue(dublinCore as any);
    repo.create.mockImplementation((value) => value as any);
    await service.create(dto({ title: 'Codex Xolotl', extent: '17 leaves' }));
    expect(repo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: { title: 'Codex Xolotl', extent: '17 leaves' },
      }),
      { conflictPaths: ['objectType', 'objectId', 'metadataFormat'] },
    );
  });

  it('refuses unknown terms when strict (assistant), as a 400', async () => {
    formats.findMetadataFormatWithTitle.mockResolvedValue(dublinCore as any);
    await expect(
      service.create(dto({ title: 'x', shelfmark: 'y' }), {
        strictTerms: true,
      }),
    ).rejects.toThrow(
      new BadRequestException('Not in the metadata format: shelfmark'),
    );
    expect(repo.upsert).not.toHaveBeenCalled();
  });

  it('keeps accepting other keys from people (older formats)', async () => {
    formats.findMetadataFormatWithTitle.mockResolvedValue(dublinCore as any);
    repo.create.mockImplementation((value) => value as any);
    await service.create(dto({ title: 'x', legacy: 'y' }));
    expect(repo.upsert).toHaveBeenCalled();
  });

  it("writes a manifest's metadata into its file, with the values saved before", async () => {
    formats.findMetadataFormatWithTitle.mockResolvedValue(dublinCore as any);
    repo.create.mockImplementation((value) => value as any);
    repo.findOne.mockResolvedValue({ metadata: { title: 'Old' } } as any);
    await service.create(dto({ title: 'Codex Xolotl' }));
    expect(repo.findOne).toHaveBeenCalledWith({
      where: {
        objectType: ObjectTypes.MANIFEST,
        objectId: 7,
        metadataFormat: { id: 1 },
      },
    });
    expect(writer.write).toHaveBeenCalledWith(
      7,
      dublinCore.metadata,
      { title: 'Codex Xolotl' },
      { title: 'Old' },
    );
  });

  it('leaves files alone for media and projects', async () => {
    formats.findMetadataFormatWithTitle.mockResolvedValue(dublinCore as any);
    repo.create.mockImplementation((value) => value as any);
    await service.create({
      ...dto({ title: 'x' }),
      objectTypes: ObjectTypes.MEDIA,
    });
    expect(repo.upsert).toHaveBeenCalled();
    expect(writer.write).not.toHaveBeenCalled();
  });

  it('duplicates nothing, without failing, when the object has no metadata', async () => {
    repo.find.mockResolvedValue([]);
    await expect(
      service.duplicateMetadata(ObjectTypes.PROJECT, 7, 8),
    ).resolves.toBeNull();
    expect(repo.upsert).not.toHaveBeenCalled();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});

describe('checkMetadataValues', () => {
  it('accepts text and null values', () => {
    expect(() =>
      checkMetadataValues(
        { title: 'x', date: null },
        formatTerms({ metadata: [{ term: 'title' }, { term: 'date' }] }),
      ),
    ).not.toThrow();
    expect(() => checkMetadataValues(undefined, null)).not.toThrow();
  });

  it('refuses non-text values and non-objects', () => {
    expect(() => checkMetadataValues({ title: 3 }, null)).toThrow(
      'metadata values must be text: title',
    );
    expect(() => checkMetadataValues(['x'], null)).toThrow(BadRequestException);
  });
});
