import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as request from 'supertest';

/**
 * Boots the whole application against a real MariaDB: every module is
 * wired, and the committed migrations run on an empty schema at startup.
 * Needs a throwaway database:
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- app
 *
 * The schema of that database is dropped first. Without the variable the
 * suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

// The application connects on a fixed port; follow E2E_DB_PORT like the
// other database suites.
jest.mock('../src/utils/constants', () => ({
  ...jest.requireActual('../src/utils/constants'),
  MARIA_DB_PORT: Number(process.env.E2E_DB_PORT ?? 3306),
}));

describeDb('AppModule (e2e, real DB)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.DB_HOST = process.env.DB_HOST ?? 'db';
    process.env.DB_DATABASE = DATABASE;
    process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'e2e-app-secret';
    // Settings seeded at startup, as in .env.dev.sample.
    process.env.ALLOW_PEERTUBE_MEDIA ??= 'true';
    process.env.ALLOW_YOUTUBE_MEDIA ??= 'true';
    process.env.MAX_UPLOAD_SIZE ??= '5';
    process.env.OPENID_CONNECTION ??= 'false';

    // Start from an empty schema, so that every migration runs.
    const reset = new DataSource({
      type: 'mariadb',
      host: process.env.DB_HOST,
      port: Number(process.env.E2E_DB_PORT ?? 3306),
      username: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: DATABASE,
    });
    await reset.initialize();
    await reset.dropDatabase();
    await reset.destroy();

    const { AppModule } = await import('../src/app.module');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it('applies every migration', async () => {
    const db = app.get(DataSource);
    expect(await db.showMigrations()).toBe(false);
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer()).get('/').expect(200);
  });
});
