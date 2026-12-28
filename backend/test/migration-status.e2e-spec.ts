import path from 'node:path';
import { DataSource } from 'typeorm';
import { DatabaseService } from '../src/BaseEntities/database/database.service';

/**
 * What the admin page says about the migrations, on a database built by the
 * committed ones. The schema of E2E_DB_DATABASE is dropped and recreated.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('migration status (e2e, real DB)', () => {
  let db: DataSource;
  let service: DatabaseService;
  let names: string[];

  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    db = await new DataSource({
      type: 'mariadb',
      host: process.env.DB_HOST ?? 'db',
      port: Number(process.env.E2E_DB_PORT ?? 3306),
      username: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: DATABASE,
      dropSchema: true,
      migrations: [path.join(__dirname, '../src/migrations/*.ts')],
    }).initialize();
    service = new DatabaseService(db);
  }, 60000);

  afterAll(async () => {
    await db?.destroy();
    jest.restoreAllMocks();
  });

  it('lists every migration as pending on an empty database, without writing to it', async () => {
    const status = await service.getMigrationStatus();
    names = status.pending;
    expect(status.last).toBeNull();
    expect(names).toHaveLength(db.migrations.length);
    await expect(db.query('SHOW TABLES')).resolves.toHaveLength(0);
  });

  it('has nothing pending once they ran', async () => {
    await db.runMigrations({ transaction: 'each' });
    const { last, pending } = await service.getMigrationStatus();
    expect(pending).toEqual([]);
    expect(last.name).toBe(names[names.length - 1]);
    expect(last.date.getTime()).toBe(Number(last.name.slice(-13)));
  }, 60000);

  it('names the pending ones after a revert, and the one before as last', async () => {
    await db.undoLastMigration();
    await db.undoLastMigration();
    const { last, pending } = await service.getMigrationStatus();
    expect(pending).toEqual(names.slice(-2));
    expect(last.name).toBe(names[names.length - 3]);
  });
});
