import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Soft delete of media: a deleted media keeps its row (with `deletedAt`)
 * and its file, so it can be restored until purged (`MEDIA_TRASH_DAYS`).
 */
export class MediaSoftDelete1796800000000 implements MigrationInterface {
  name = 'MediaSoftDelete1796800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`media\` ADD \`deletedAt\` datetime(6) NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX \`IDX_media_deleted_at\` ON \`media\` (\`deletedAt\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Media in the trash still have their row and their file: without the
    // column they come back in every list, as if restored. Nothing is lost.
    await queryRunner.query(`DROP INDEX \`IDX_media_deleted_at\` ON \`media\``);
    await queryRunner.query(`ALTER TABLE \`media\` DROP COLUMN \`deletedAt\``);
  }
}
