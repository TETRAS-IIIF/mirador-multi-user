import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Index on `snapshot.hash`: the public route GET /snapshots/:hash looks a
 * snapshot up by hash on every view (root_repo_claude#37). Not unique:
 * existing data has not been checked for duplicates.
 */
export class SnapshotHashIndex1797500000000 implements MigrationInterface {
  name = 'SnapshotHashIndex1797500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX \`IDX_a45f864714e32770c8510199bf\` ON \`snapshot\` (\`hash\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX \`IDX_a45f864714e32770c8510199bf\` ON \`snapshot\``,
    );
  }
}
