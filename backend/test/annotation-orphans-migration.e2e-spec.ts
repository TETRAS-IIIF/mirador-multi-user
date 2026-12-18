import path from 'node:path';
import { DataSource, QueryRunner } from 'typeorm';
import { AnnotationProjectForeignKeys1797700000000 } from '../src/migrations/1797700000000-AnnotationProjectForeignKeys';

/**
 * The migration that ties annotations to their project, on a database built by
 * the committed migrations and holding annotations of a deleted project.
 * The schema of E2E_DB_DATABASE is dropped and recreated.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

const TABLES = [
  'annotation',
  'annotation_page',
  'annotation_rejection',
  'annotation_batch',
];
const DELETED = 999;

describeDb('annotation foreign keys migration (e2e, real DB)', () => {
  const migration = new AnnotationProjectForeignKeys1797700000000();
  let db: DataSource;
  let runner: QueryRunner;
  let kept: number;

  const projectsIn = async (table: string) =>
    (
      await db.query(
        `SELECT DISTINCT projectId FROM \`${table}\` ORDER BY projectId`,
      )
    ).map((row: { projectId: number }) => row.projectId);

  const seed = async (projectId: number) => {
    const { insertId } = await db.query(
      `INSERT INTO annotation_batch (projectId, createdById, kind, model) VALUES (?, 1, 'tag', 'm')`,
      [projectId],
    );
    await db.query(
      `INSERT INTO annotation_page (projectId, annotationPageId, content) VALUES (?, 'p', '{}')`,
      [projectId],
    );
    await db.query(
      `INSERT INTO annotation_rejection (projectId, annotationId, rejectedById) VALUES (?, 'r', 1)`,
      [projectId],
    );
    await db.query(
      `INSERT INTO annotation (projectId, annotationId, annotationPageId, content, batchId) VALUES (?, 'a', 'p', '{"body":"é"}', ?)`,
      [projectId, insertId],
    );
  };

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

    ({ insertId: kept } = await db.query(
      `INSERT INTO project (title, ownerId) VALUES ('kept', 1)`,
    ));
    await seed(kept);
    await seed(DELETED);
  }, 60000);

  afterAll(async () => {
    await runner?.release();
    await db?.destroy();
    jest.restoreAllMocks();
  });

  it('moves the rows of deleted projects aside, and only those', async () => {
    await migration.up(runner);
    for (const table of TABLES) {
      expect(await projectsIn(table)).toEqual([kept]);
      expect(await projectsIn(`orphan_${table}`)).toEqual([DELETED]);
    }
  });

  it('can run again after an interrupted attempt', async () => {
    await migration.up(runner);
    for (const table of TABLES) {
      expect(await projectsIn(table)).toEqual([kept]);
      expect(await projectsIn(`orphan_${table}`)).toEqual([DELETED]);
    }
  });

  it('refuses annotations of a project that does not exist', async () => {
    await expect(seed(DELETED)).rejects.toThrow(/foreign key/i);
  });

  it('puts every row back when reverted', async () => {
    await migration.down(runner);
    for (const table of TABLES) {
      expect(await projectsIn(table)).toEqual([kept, DELETED]);
      expect(await runner.hasTable(`orphan_${table}`)).toBe(false);
    }
    const [row] = await db.query(
      `SELECT a.content, a.batchId, b.projectId FROM annotation a JOIN annotation_batch b ON b.id = a.batchId WHERE a.projectId = ?`,
      [DELETED],
    );
    expect(row.projectId).toBe(DELETED);
    expect(row.content).toEqual({ body: 'é' });
  });

  it('creates no archive table when there is nothing to move', async () => {
    for (const table of TABLES) {
      await db.query(`DELETE FROM \`${table}\` WHERE projectId = ?`, [DELETED]);
    }
    await migration.up(runner);
    expect(await runner.hasTable('orphan_annotation')).toBe(false);
    await db.query('DELETE FROM project WHERE id = ?', [kept]);
    for (const table of TABLES) expect(await projectsIn(table)).toEqual([]);
  });
});
