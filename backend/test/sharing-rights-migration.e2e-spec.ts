import path from 'node:path';
import { DataSource, QueryRunner } from 'typeorm';
import { UniqueSharingRights1797800000000 } from '../src/migrations/1797800000000-UniqueSharingRights';

/**
 * The migration that keeps one right per group and item, on a database built
 * by the committed migrations. The schema of E2E_DB_DATABASE is dropped and
 * recreated.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

describeDb('unique sharing rights migration (e2e, real DB)', () => {
  const migration = new UniqueSharingRights1797800000000();
  let db: DataSource;
  let runner: QueryRunner;

  const rows = async (table: string) =>
    (
      await db.query(
        `SELECT project, user_group, rights FROM \`${table}\` ORDER BY project, user_group, rights`,
      )
    ).map((r: any) => `${r.project}/${r.user_group}:${r.rights}`);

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
    await db.runMigrations({ transaction: 'each' });
    runner = db.createQueryRunner();
    await migration.down(runner);
    await db.query(
      `INSERT INTO project (id, title, ownerId) VALUES (1, 'a', 1), (2, 'b', 1)`,
    );
    await db.query(
      `INSERT INTO user_group (id, title, ownerId, type) SELECT seq, 'g', 1, 'multi-user' FROM seq_1_to_3`,
    );
    await db.query(
      `INSERT INTO link_group_project (project, user_group, rights) VALUES
        (1, 1, 'reader'), (1, 1, 'admin'), (1, 1, 'editor'),
        (1, 2, 'reader'), (1, 2, 'editor'),
        (1, 3, 'reader'), (2, 1, 'reader')`,
    );
  }, 60000);

  afterAll(async () => {
    await runner?.release();
    await db?.destroy();
    jest.restoreAllMocks();
  });

  const kept = ['1/1:admin', '1/2:editor', '1/3:reader', '2/1:reader'];
  const moved = ['1/1:reader', '1/1:editor', '1/2:reader'];

  it('keeps the highest right of each pair and sets the others aside', async () => {
    await migration.up(runner);
    expect(await rows('link_group_project')).toEqual(kept);
    expect(await rows('duplicate_link_group_project')).toEqual(moved);
    expect(await runner.hasTable('duplicate_link_media_group')).toBe(false);
  });

  it('can run again after an interrupted attempt', async () => {
    await migration.up(runner);
    expect(await rows('link_group_project')).toEqual(kept);
    expect(await rows('duplicate_link_group_project')).toEqual(moved);
  });

  it('refuses a second right for the same pair', async () => {
    await expect(
      db.query(
        `INSERT INTO link_group_project (project, user_group, rights) VALUES (1, 3, 'admin')`,
      ),
    ).rejects.toThrow(/duplicate/i);
  });

  it('puts the other rights back when reverted, and can be applied again', async () => {
    await migration.down(runner);
    expect((await rows('link_group_project')).sort()).toEqual(
      [...kept, ...moved].sort(),
    );
    expect(await runner.hasTable('duplicate_link_group_project')).toBe(false);
    await migration.up(runner);
    expect(await rows('link_group_project')).toEqual(kept);
  });
});
