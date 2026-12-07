import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Free tags on a media (bulk "Add tag" in the media library, the folder name
 * on folder upload). Existing media get no tag (null). Idempotent.
 */
export class MediaTags1796700000000 implements MigrationInterface {
  name = 'MediaTags1796700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`media\` ADD COLUMN IF NOT EXISTS \`tags\` json NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`media\` DROP COLUMN IF EXISTS \`tags\``,
    );
  }
}
