import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { MetadataController } from './metadata.controller';
import { MetadataService } from './metadata.service';
import { MetadataAccessService } from './metadata-access.service';
import { CreateMetadataDto } from './dto/create-metadata.dto';
import { ObjectTypes } from '../../enum/ObjectTypes';
import { ActionType } from '../../enum/actions';
import { AuthGuard } from '../../auth/auth.guard';

describe('MetadataController', () => {
  let controller: MetadataController;
  let service: jest.Mocked<MetadataService>;
  let access: { check: jest.Mock };

  const authGuardMock = {
    canActivate: jest.fn().mockReturnValue(true),
  };
  const request = (headers: Record<string, string> = {}) => ({
    user: { sub: 3 },
    headers,
  });

  beforeEach(async () => {
    const serviceMock: Partial<jest.Mocked<MetadataService>> = {
      create: jest.fn(),
      getMetadataForObjectId: jest.fn(),
    };
    access = { check: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MetadataController],
      providers: [
        { provide: MetadataService, useValue: serviceMock },
        { provide: MetadataAccessService, useValue: access },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue(authGuardMock)
      .compile();

    controller = module.get(MetadataController);
    service = module.get(MetadataService) as jest.Mocked<MetadataService>;
  });

  const dto = {
    objectTypes: ObjectTypes.MANIFEST,
    objectId: 7,
    metadataFormatTitle: 'Dublin Core',
    metadata: { title: 'Codex Xolotl' },
    ownerId: 3,
  } as CreateMetadataDto;

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('create() checks the right to edit the object, then saves', async () => {
    const created = { id: 1 };
    service.create.mockResolvedValue(created as any);

    const result = await controller.create(dto, request());

    expect(access.check).toHaveBeenCalledWith(
      ActionType.UPDATE,
      3,
      ObjectTypes.MANIFEST,
      7,
    );
    expect(service.create).toHaveBeenCalledWith(dto, { strictTerms: false });
    expect(result).toBe(created);
  });

  it('create() saves nothing without the right to edit', async () => {
    access.check.mockRejectedValue(new ForbiddenException());
    await expect(controller.create(dto, request())).rejects.toThrow(
      ForbiddenException,
    );
    expect(service.create).not.toHaveBeenCalled();
  });

  it('create() only accepts format terms from the assistant', async () => {
    await controller.create(dto, request({ 'x-mmu-client': 'assistant' }));
    expect(service.create).toHaveBeenCalledWith(dto, { strictTerms: true });
  });

  it('getMetadataForObject() checks the right to read, then reads', async () => {
    const metadata = { id: 1 };
    service.getMetadataForObjectId.mockResolvedValue(metadata as any);

    const result = await controller.getMetadataForObject(
      ObjectTypes.MEDIA,
      42 as any,
      request(),
    );

    expect(access.check).toHaveBeenCalledWith(
      ActionType.READ,
      3,
      ObjectTypes.MEDIA,
      42,
    );
    expect(service.getMetadataForObjectId).toHaveBeenCalledWith(
      ObjectTypes.MEDIA,
      42,
    );
    expect(result).toBe(metadata);
  });

  it('getMetadataForObject() reads nothing without access', async () => {
    access.check.mockRejectedValue(new ForbiddenException());
    await expect(
      controller.getMetadataForObject(ObjectTypes.MEDIA, 42 as any, request()),
    ).rejects.toThrow(ForbiddenException);
    expect(service.getMetadataForObjectId).not.toHaveBeenCalled();
  });
});
