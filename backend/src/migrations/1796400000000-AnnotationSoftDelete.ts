import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Soft delete of annotations: deleted and rejected annotations keep their
 * row (with `deletedAt`) so they can be restored, until purged.
 */
export class AnnotationSoftDelete1796400000000 implements MigrationInterface {
  name = 'AnnotationSoftDelete1796400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` ADD \`deletedAt\` datetime(6) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`annotation\` ADD \`deletedById\` int NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX \`IDX_annotation_deleted_at\` ON \`annotation\` (\`deletedAt\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Without the column, deleted annotations would come back: they go for
    // good, as before this migration.
    await queryRunner.query(
      `DELETE FROM \`annotation\` WHERE \`deletedAt\` IS NOT NULL`,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_annotation_deleted_at\` ON \`annotation\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`annotation\` DROP COLUMN \`deletedById\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`annotation\` DROP COLUMN \`deletedAt\``,
    );
  }
}
