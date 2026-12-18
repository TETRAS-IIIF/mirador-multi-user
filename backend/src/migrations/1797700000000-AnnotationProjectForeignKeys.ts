import { MigrationInterface, QueryRunner } from 'typeorm';

/** Batches come last: annotations point to them. */
const TABLES = [
  ['annotation', 'FK_annotation_project'],
  ['annotation_page', 'FK_annotation_page_project'],
  ['annotation_rejection', 'FK_annotation_rejection_project'],
  ['annotation_batch', 'FK_annotation_batch_project'],
] as const;

const IS_ORPHAN = `\`projectId\` NOT IN (SELECT \`id\` FROM \`project\`)`;

/**
 * Deleting a project deletes its annotations, pages, batches and rejections.
 *
 * Rows left by projects deleted earlier would make the foreign keys fail: they
 * are moved to `orphan_<table>` tables, not destroyed. See docs/ORPHANS.md to
 * look at them and drop them. `down` puts them back.
 *
 * Each step can be run again if a previous attempt stopped halfway.
 */
export class AnnotationProjectForeignKeys1797700000000 implements MigrationInterface {
  name = 'AnnotationProjectForeignKeys1797700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, foreignKey] of TABLES) {
      const [{ orphans }] = await queryRunner.query(
        `SELECT COUNT(*) AS orphans FROM \`${table}\` WHERE ${IS_ORPHAN}`,
      );
      if (Number(orphans) > 0) {
        await queryRunner.query(
          `CREATE TABLE IF NOT EXISTS \`orphan_${table}\` LIKE \`${table}\``,
        );
        await queryRunner.query(
          `INSERT IGNORE INTO \`orphan_${table}\` SELECT * FROM \`${table}\` WHERE ${IS_ORPHAN}`,
        );
        await queryRunner.query(`DELETE FROM \`${table}\` WHERE ${IS_ORPHAN}`);
        console.log(
          `${orphans} row(s) of deleted projects moved from ${table} to orphan_${table}`,
        );
      }
      await queryRunner.query(
        `ALTER TABLE \`${table}\` ADD CONSTRAINT \`${foreignKey}\` FOREIGN KEY IF NOT EXISTS (\`projectId\`) REFERENCES \`project\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table, foreignKey] of [...TABLES].reverse()) {
      await queryRunner.query(
        `ALTER TABLE \`${table}\` DROP FOREIGN KEY IF EXISTS \`${foreignKey}\``,
      );
      if (await queryRunner.hasTable(`orphan_${table}`)) {
        await queryRunner.query(
          `INSERT IGNORE INTO \`${table}\` SELECT * FROM \`orphan_${table}\``,
        );
        await queryRunner.query(`DROP TABLE \`orphan_${table}\``);
      }
    }
    // Index MariaDB added for the foreign key; the other tables had their own.
    await queryRunner.query(
      'ALTER TABLE `annotation_page` DROP INDEX IF EXISTS `FK_annotation_page_project`',
    );
  }
}
