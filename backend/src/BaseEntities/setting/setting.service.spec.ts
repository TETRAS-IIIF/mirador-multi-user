import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { SettingsService } from './setting.service';
import { Setting } from './Entities/setting.entity';
import { AuthService } from '../../auth/auth.service';
import { DatabaseService } from '../database/database.service';

describe('SettingsService', () => {
  let service: SettingsService;
  let repo: Partial<jest.Mocked<Repository<Setting>>>;
  let dbService: Partial<jest.Mocked<DatabaseService>>;

  beforeEach(async () => {
    const repoMock: Partial<jest.Mocked<Repository<Setting>>> = {
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    };
    repo = repoMock;

    const authServiceMock: Partial<jest.Mocked<AuthService>> = {
      findProfile: jest.fn(),
    };

    const dbServiceMock: Partial<jest.Mocked<DatabaseService>> = {
      getLastMigrationDate: jest.fn(),
      getDatabaseSizeMB: jest.fn(),
    };
    dbService = dbServiceMock;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SettingsService,
        {
          provide: getRepositoryToken(Setting),
          useValue: repoMock,
        },
        {
          provide: AuthService,
          useValue: authServiceMock,
        },
        {
          provide: DatabaseService,
          useValue: dbServiceMock,
        },
      ],
    }).compile();

    service = module.get<SettingsService>(SettingsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('getPublic() returns only what the UI needs before login', async () => {
    repo.find.mockResolvedValue([
      { id: 1, key: 'ALLOW_NEW_USER', value: 'true' },
      { id: 2, key: 'CLASSIC_AUTHENTICATION', value: 'true' },
      { id: 3, key: 'MAX_UPLOAD_SIZE', value: '10' },
      { id: 4, key: 'BUSINESS_ALERT_ACTIVATED', value: 'false' },
      { id: 5, key: 'TEST_FEATURES', value: 'false' },
      { id: 6, key: 'ALLOW_PUBLISH', value: 'true' },
      { id: 7, key: 'EXPLORE_ENABLED', value: 'false' },
    ] as Setting[]);

    const result = await service.getPublic();

    expect(result.mutableSettings.map((s) => s.key)).toEqual([
      'ALLOW_NEW_USER',
      'CLASSIC_AUTHENTICATION',
      'MAX_UPLOAD_SIZE',
      'ALLOW_PUBLISH',
      'EXPLORE_ENABLED',
    ]);
    expect(result.unMutableSettings.map(([key]) => key)).toEqual([
      'INSTANCE_NAME',
    ]);
    // No instance information is computed for an anonymous caller.
    expect(dbService.getDatabaseSizeMB).not.toHaveBeenCalled();
    expect(dbService.getLastMigrationDate).not.toHaveBeenCalled();
  });
});
