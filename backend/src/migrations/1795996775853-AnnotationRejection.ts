import { MigrationInterface, QueryRunner } from 'typeorm';

/** Why people rejected assistant drafts (the drafts are deleted). */
export class AnnotationRejection1795996775853 implements MigrationInterface {
  name = 'AnnotationRejection1795996775853';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`annotation_rejection\` (\`id\` int NOT NULL AUTO_INCREMENT, \`projectId\` int NOT NULL, \`annotationId\` varchar(512) NOT NULL, \`batchId\` int NULL, \`model\` varchar(100) NULL, \`kind\` varchar(32) NULL, \`reason\` enum ('wrong_region', 'wrong_text', 'wrong_tags', 'not_useful', 'duplicate', 'other') NULL, \`comment\` varchar(500) NULL, \`rejectedById\` int NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`IDX_annotation_rejection_project\` (\`projectId\`), INDEX \`IDX_annotation_rejection_model\` (\`model\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`annotation_rejection\``);
  }
}
