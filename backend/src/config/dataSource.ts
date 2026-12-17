import { join } from 'path';
import { DataSource } from 'typeorm';
import { MARIA_DB_PORT } from '../utils/constants';

export default new DataSource({
  type: 'mariadb',
  host: process.env.DB_HOST,
  port: MARIA_DB_PORT,
  username: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_DATABASE,
  // Same as db.config.ts: dates in UTC whatever TZ is.
  timezone: 'Z',
  // Relative to this file, so the same data source works from the sources
  // (ts-node, dev) and from the compiled dist (production image).
  entities: [join(__dirname, '..', '**', '*.entity.{ts,js}')],
  migrations: [join(__dirname, '..', 'migrations', '*.{ts,js}')],
});
