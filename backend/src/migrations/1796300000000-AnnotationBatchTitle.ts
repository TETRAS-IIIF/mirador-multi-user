import { MigrationInterface, QueryRunner } from 'typeorm';

export class AnnotationBatchTitle1796300000000 implements MigrationInterface {
  name = 'AnnotationBatchTitle1796300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation_batch\` ADD \`title\` varchar(200) NULL DEFAULT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation_batch\` DROP COLUMN \`title\``,
    );
  }
}
