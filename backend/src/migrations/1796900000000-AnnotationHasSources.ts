import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Whether an annotation cites web pages (`linking` bodies with an http(s)
 * `id`, the assistant's sources), kept in a column so the annotations page
 * can filter on it. Existing rows are filled at the next backend start:
 * SEARCH_FIELDS_VERSION moved to 2, so `refreshSearchFields` derives the
 * column from each row's content without touching `updatedAt`. Idempotent.
 */
export class AnnotationHasSources1796900000000 implements MigrationInterface {
  name = 'AnnotationHasSources1796900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` ADD COLUMN IF NOT EXISTS \`hasSources\` tinyint NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` DROP COLUMN IF EXISTS \`hasSources\``,
    );
  }
}
