import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Columns derived from each annotation's content (text, creator, tags,
 * uncertainty, date), so the annotations page filters and pages in SQL.
 * They are filled by the backend at startup (AnnotationService), not here.
 */
export class AnnotationSearchFields1795994101946 implements MigrationInterface {
  name = 'AnnotationSearchFields1795994101946';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`annotation\` ADD \`searchText\` text NULL, ADD \`creatorName\` varchar(255) NULL, ADD \`tags\` json NULL, ADD \`uncertain\` tinyint NOT NULL DEFAULT 0, ADD \`annotatedAt\` datetime NULL, ADD \`searchFieldsVersion\` int NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `CREATE INDEX \`IDX_annotation_project_annotated_at\` ON \`annotation\` (\`projectId\`, \`annotatedAt\`)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX \`IDX_annotation_project_annotated_at\` ON \`annotation\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`annotation\` DROP COLUMN \`searchFieldsVersion\`, DROP COLUMN \`annotatedAt\`, DROP COLUMN \`uncertain\`, DROP COLUMN \`tags\`, DROP COLUMN \`creatorName\`, DROP COLUMN \`searchText\``,
    );
  }
}
