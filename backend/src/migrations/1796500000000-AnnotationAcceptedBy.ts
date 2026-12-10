import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Who accepted a draft and when, kept on the row (the name as it was then),
 * so the annotations page can say "checked by <name> on <date>". Rows
 * accepted before this migration keep only `acceptedById`.
 */
export class AnnotationAcceptedBy1796500000000 implements MigrationInterface {
  name = 'AnnotationAcceptedBy1796500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` ADD \`acceptedByName\` varchar(300) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`annotation\` ADD \`acceptedAt\` datetime(6) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` DROP COLUMN \`acceptedAt\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`annotation\` DROP COLUMN \`acceptedByName\``,
    );
  }
}
