import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource, MigrationExecutor } from 'typeorm';

export interface MigrationStatus {
  /**
   * The migration that ran last. `date` comes from the timestamp in its name:
   * when it was written, not when it ran (TypeORM doesn't record that).
   */
  last: { name: string; date: Date } | null;
  /** Names of the committed migrations not applied yet, in running order. */
  pending: string[];
}

@Injectable()
export class DatabaseService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DatabaseService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * After the migrations ran (at startup), warns when the database still
   * differs from the code: an existing instance that was not synced, or a
   * schema change committed without its migration.
   */
  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const differences = await this.schemaDifferences();
      if (differences.length > 0) {
        this.logger.warn(
          `The database schema differs from the code (${differences.length} change(s) needed). ` +
            'Run `just migration check` to see them, and `just migration sync` on an existing instance.',
        );
      }
    } catch (error) {
      this.logger.warn(`Could not compare the database schema: ${error}`);
    }
  }

  /** SQL TypeORM would run to make the database match the entities. */
  async schemaDifferences(): Promise<string[]> {
    const sql = await this.dataSource.driver.createSchemaBuilder().log();
    return sql.upQueries.map((q) => q.query);
  }

  /** Read-only: same rule as TypeORM when it applies the migrations. */
  async getMigrationStatus(): Promise<MigrationStatus> {
    const executor = new MigrationExecutor(this.dataSource);
    // Most recent run first.
    const [last] = await executor.getExecutedMigrations();
    const pending = await executor.getPendingMigrations();
    return {
      last: last ? { name: last.name, date: new Date(last.timestamp) } : null,
      pending: pending.map(({ name }) => name),
    };
  }

  async getDatabaseSizeMB(): Promise<string | null> {
    const dbName = this.dataSource.options.database;

    const result = await this.dataSource.query(
      `
          SELECT ROUND(SUM(data_length + index_length) / 1024 / 1024, 2) AS size_mb
          FROM information_schema.tables
          WHERE table_schema = ?
          GROUP BY table_schema
      `,
      [dbName],
    );

    // Without the unit: the admin page adds it, translated.
    return result[0]?.size_mb ? String(result[0].size_mb) : null;
  }
}
