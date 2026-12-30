import { noPlans } from '../../plans/no-plans.testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { LinkManifestGroupService } from './link-manifest-group.service';
import { LinkManifestGroupController } from './link-manifest-group.controller';
import { manifestOrigin } from '../../enum/origins';
import { ActionType } from '../../enum/actions';
import { UPLOAD_FOLDER } from '../../utils/constants';

// Every test file gets its own empty upload folder.
jest.mock('../../utils/constants', () => {
  const fs = jest.requireActual('fs');
  const os = jest.requireActual('os');
  const path = jest.requireActual('path');
  return {
    ...jest.requireActual('../../utils/constants'),
    UPLOAD_FOLDER: fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-upload-')),
  };
});

const JSON_V2 = {
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  type: 'Manifest',
  items: [],
};

describe('LinkManifestGroupService.updateManifestJson', () => {
  const manifestService = { findOne: jest.fn() };
  const service = new LinkManifestGroupService(
    {} as any,
    manifestService as any,
    {} as any,
    {} as any,
  );

  beforeAll(() => {
    mkdirSync(join(UPLOAD_FOLDER, 'h1'), { recursive: true });
    writeFileSync(join(UPLOAD_FOLDER, 'h1', 'm.json'), '{}');
  });
  beforeEach(() => manifestService.findOne.mockReset());

  it('writes the file whose location is in the database', async () => {
    manifestService.findOne.mockResolvedValue({
      id: 7,
      origin: manifestOrigin.UPLOAD,
      hash: 'h1',
      path: 'm.json',
    });
    await service.updateManifestJson(7, JSON_V2);
    expect(
      JSON.parse(readFileSync(join(UPLOAD_FOLDER, 'h1/m.json'), 'utf8')),
    ).toEqual(JSON_V2);
  });

  it('refuses linked manifests', async () => {
    manifestService.findOne.mockResolvedValue({
      id: 8,
      origin: manifestOrigin.LINK,
      path: 'https://x/m.json',
    });
    await expect(service.updateManifestJson(8, JSON_V2)).rejects.toThrow(
      UnsupportedMediaTypeException,
    );
  });

  it('refuses a location leaving the upload folder', async () => {
    manifestService.findOne.mockResolvedValue({
      id: 9,
      origin: manifestOrigin.CREATE,
      hash: '..',
      path: '../outside.json',
    });
    await expect(service.updateManifestJson(9, JSON_V2)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('refuses unknown manifests and non-object JSON', async () => {
    manifestService.findOne.mockResolvedValue(null);
    await expect(service.updateManifestJson(10, JSON_V2)).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.updateManifestJson(7, ['x'])).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.updateManifestJson(7, null)).rejects.toThrow(
      BadRequestException,
    );
  });
});

describe('LinkManifestGroupController manifest JSON', () => {
  const service = {
    // Like the real one: runs the callback when allowed, returns (not
    // throws) a ForbiddenException otherwise.
    checkPolicies: jest.fn(),
    updateManifestJson: jest.fn(async () => ({ message: 'ok' })),
    getAllManifestsGroup: jest.fn(async () => []),
  };
  const controller = new LinkManifestGroupController(service as any, noPlans);
  const request = (headers: Record<string, string> = {}) => ({
    user: { sub: 3 },
    headers,
  });
  const allow = () =>
    service.checkPolicies.mockImplementation(async (_a, _u, _id, cb) => cb());
  const refuse = () =>
    service.checkPolicies.mockImplementation(
      async () => new ForbiddenException(),
    );

  beforeEach(() => jest.clearAllMocks());

  it('needs the right to edit, and uses the id only (not path or hash)', async () => {
    allow();
    await controller.UpdateManifest(
      { manifestId: 7, json: JSON_V2, path: '../../x', hash: 'evil' } as any,
      request(),
    );
    expect(service.checkPolicies).toHaveBeenCalledWith(
      ActionType.UPDATE,
      3,
      7,
      expect.any(Function),
    );
    expect(service.updateManifestJson).toHaveBeenCalledWith(7, JSON_V2);
  });

  it('writes nothing without the right to edit', async () => {
    refuse();
    await expect(
      controller.UpdateManifest({ manifestId: 7, json: JSON_V2 }, request()),
    ).rejects.toThrow(ForbiddenException);
    expect(service.updateManifestJson).not.toHaveBeenCalled();
  });

  it('requires a manifest id', async () => {
    allow();
    await expect(
      controller.UpdateManifest({ json: JSON_V2 }, request()),
    ).rejects.toThrow(BadRequestException);
  });

  it('lists who can access a manifest only to those who can read it', async () => {
    refuse();
    await expect(controller.getManifestById(7, request())).rejects.toThrow(
      ForbiddenException,
    );
    allow();
    await controller.getManifestById(7, request());
    expect(service.checkPolicies).toHaveBeenLastCalledWith(
      ActionType.READ,
      3,
      7,
      expect.any(Function),
    );
  });
});
