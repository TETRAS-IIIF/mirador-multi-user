import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * How sure the assistant was of a draft (`confidence` in its content: low,
 * medium or high), kept in a column so the review queue can show "Check
 * carefully" first and filter on it. Existing rows are filled from their
 * content; rows without a valid value stay null (not rated). Idempotent.
 */
export class AnnotationConfidence1796600000000 implements MigrationInterface {
  name = 'AnnotationConfidence1796600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` ADD COLUMN IF NOT EXISTS \`confidence\` enum ('low', 'medium', 'high') NULL`,
    );
    // `updatedAt` kept: open pages must not see a conflict.
    await queryRunner.query(
      `UPDATE \`annotation\` SET \`confidence\` = JSON_UNQUOTE(JSON_EXTRACT(\`content\`, '$.confidence')), \`updatedAt\` = \`updatedAt\` WHERE \`confidence\` IS NULL AND JSON_VALID(\`content\`) AND JSON_UNQUOTE(JSON_EXTRACT(\`content\`, '$.confidence')) IN ('low', 'medium', 'high')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` DROP COLUMN IF EXISTS \`confidence\``,
    );
  }
}
