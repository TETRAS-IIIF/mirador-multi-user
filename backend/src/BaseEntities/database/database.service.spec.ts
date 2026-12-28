import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Migration, MigrationExecutor } from 'typeorm';
import { DatabaseService } from './database.service';

describe('DatabaseService', () => {
  let service: DatabaseService;
  let dataSource: jest.Mocked<DataSource>;

  beforeEach(async () => {
    const dataSourceMock: Partial<jest.Mocked<DataSource>> = {
      query: jest.fn(),
      options: {
        database: 'test_db',
      } as any,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DatabaseService,
        {
          provide: DataSource,
          useValue: dataSourceMock,
        },
      ],
    }).compile();

    service = module.get(DatabaseService);
    dataSource = module.get(DataSource) as jest.Mocked<DataSource>;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getMigrationStatus()', () => {
    const migrationsAre = (executed: Migration[], pending: Migration[]) => {
      // All that TypeORM's MigrationExecutor reads when it is created.
      (dataSource as any).driver = {
        options: {},
        buildTableName: (name: string) => name,
      };
      jest
        .spyOn(MigrationExecutor.prototype, 'getExecutedMigrations')
        .mockResolvedValue(executed);
      jest
        .spyOn(MigrationExecutor.prototype, 'getPendingMigrations')
        .mockResolvedValue(pending);
    };
    afterEach(() => jest.restoreAllMocks());

    it('gives the last migration run, with the date in its name', async () => {
      // Run last although written first: merged late.
      migrationsAre(
        [
          new Migration(2, 1731580800000, 'Late1731580800000'),
          new Migration(1, 1798000000000, 'Early1798000000000'),
        ],
        [],
      );

      await expect(service.getMigrationStatus()).resolves.toEqual({
        last: {
          name: 'Late1731580800000',
          date: new Date('2024-11-14T10:40:00.000Z'),
        },
        pending: [],
      });
    });

    it('names the pending migrations, also when none ran yet', async () => {
      migrationsAre(
        [],
        [
          new Migration(undefined, 1797000000000, 'A1797000000000'),
          new Migration(undefined, 1798000000000, 'B1798000000000'),
        ],
      );

      await expect(service.getMigrationStatus()).resolves.toEqual({
        last: null,
        pending: ['A1797000000000', 'B1798000000000'],
      });
    });
  });

  it('getDatabaseSizeMB() returns size when row exists', async () => {
    (dataSource.query as jest.Mock).mockResolvedValue([{ size_mb: 12.34 }]);

    const result = await service.getDatabaseSizeMB();

    expect(dataSource.query).toHaveBeenCalledWith(
      `
          SELECT ROUND(SUM(data_length + index_length) / 1024 / 1024, 2) AS size_mb
          FROM information_schema.tables
          WHERE table_schema = ?
          GROUP BY table_schema
      `,
      ['test_db'],
    );
    expect(result).toBe('12.34 MB');
  });

  it('getDatabaseSizeMB() returns null when no rows', async () => {
    (dataSource.query as jest.Mock).mockResolvedValue([]);

    const result = await service.getDatabaseSizeMB();

    expect(result).toBeNull();
  });

  it('warns at startup when the schema differs from the code, not when it matches', async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const log = jest.fn();
    (dataSource as any).driver = {
      createSchemaBuilder: () => ({ log }),
    };
    const warn = jest
      .spyOn((service as any).logger, 'warn')
      .mockImplementation(() => undefined);
    try {
      log.mockResolvedValue({ upQueries: [], downQueries: [] });
      await service.onApplicationBootstrap();
      expect(warn).not.toHaveBeenCalled();

      log.mockResolvedValue({
        upQueries: [{ query: 'ALTER TABLE `annotation` ADD `version` int' }],
        downQueries: [],
      });
      await expect(service.schemaDifferences()).resolves.toEqual([
        'ALTER TABLE `annotation` ADD `version` int',
      ]);
      await service.onApplicationBootstrap();
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('just migration check'),
      );

      // A failing comparison never stops the backend.
      log.mockRejectedValue(new Error('no connection'));
      await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    } finally {
      process.env.NODE_ENV = env;
    }
  });
});
