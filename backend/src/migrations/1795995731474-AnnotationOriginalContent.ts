import { MigrationInterface, QueryRunner } from 'typeorm';

/** The assistant's version of an AI annotation, kept when a person edits it. */
export class AnnotationOriginalContent1795995731474 implements MigrationInterface {
  name = 'AnnotationOriginalContent1795995731474';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` ADD \`originalContent\` json NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` DROP COLUMN \`originalContent\``,
    );
  }
}
