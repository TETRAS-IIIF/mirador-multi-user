import { MigrationInterface, QueryRunner } from 'typeorm';

/** [table, shared item, who gets it, old unique index, new unique index] */
const LINKS = [
  [
    'link_group_project',
    'project',
    'user_group',
    'constraint_right_project_userGroup',
    'UQ_link_group_project_pair',
  ],
  [
    'link_media_group',
    'media',
    'user_group',
    'constraint_right_media_userGroup',
    'UQ_link_media_group_pair',
  ],
  [
    'link_manifest_group',
    'manifest',
    'user_group',
    'constraint_right_manifest_userGroup',
    'UQ_link_manifest_group_pair',
  ],
  [
    'link_user_group',
    'user_id',
    'user_group',
    'constrain_right_user_userGroup',
    'UQ_link_user_group_pair',
  ],
] as const;

const RANKS = `'reader', 'editor', 'admin'`;

/**
 * One right per group and item. The unique index included the right, so
 * sharing twice with different rights made two rows; the highest one won.
 *
 * The highest right is kept, so nobody loses access. The other rows move to
 * `duplicate_<table>` tables, created only when needed: see
 * docs/DUPLICATE_RIGHTS.md to review them. `down` puts them back.
 *
 * Each step can be run again if a previous attempt stopped halfway.
 */
export class UniqueSharingRights1797800000000 implements MigrationInterface {
  name = 'UniqueSharingRights1797800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, item, holder, oldIndex, newIndex] of LINKS) {
      const sameWithHigherRight = `EXISTS (
        SELECT 1 FROM \`${table}\` best
        WHERE best.\`${item}\` = link.\`${item}\`
          AND best.\`${holder}\` = link.\`${holder}\`
          AND FIELD(best.\`rights\`, ${RANKS}) > FIELD(link.\`rights\`, ${RANKS}))`;
      const lower: { id: number }[] = await queryRunner.query(
        `SELECT link.\`id\` FROM \`${table}\` link WHERE ${sameWithHigherRight}`,
      );
      if (lower.length > 0) {
        const ids = lower.map(({ id }) => Number(id)).join(', ');
        await queryRunner.query(
          `CREATE TABLE IF NOT EXISTS \`duplicate_${table}\` LIKE \`${table}\``,
        );
        await queryRunner.query(
          `INSERT IGNORE INTO \`duplicate_${table}\` SELECT * FROM \`${table}\` WHERE \`id\` IN (${ids})`,
        );
        await queryRunner.query(
          `DELETE FROM \`${table}\` WHERE \`id\` IN (${ids})`,
        );
        console.log(
          `${lower.length} lower duplicate right(s) moved from ${table} to duplicate_${table}`,
        );
      }
      await queryRunner.query(
        `ALTER TABLE \`${table}\` ADD UNIQUE INDEX IF NOT EXISTS \`${newIndex}\` (\`${item}\`, \`${holder}\`), DROP INDEX IF EXISTS \`${oldIndex}\``,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table, item, holder, oldIndex, newIndex] of LINKS) {
      // The foreign key on the item needs an index of its own again.
      const [{ foreignKey }] = await queryRunner.query(
        `SELECT \`CONSTRAINT_NAME\` AS foreignKey FROM \`information_schema\`.\`KEY_COLUMN_USAGE\`
         WHERE \`TABLE_SCHEMA\` = DATABASE() AND \`TABLE_NAME\` = ? AND \`COLUMN_NAME\` = ? AND \`REFERENCED_TABLE_NAME\` IS NOT NULL`,
        [table, item],
      );
      await queryRunner.query(
        `ALTER TABLE \`${table}\` ADD INDEX IF NOT EXISTS \`${foreignKey}\` (\`${item}\`), ADD UNIQUE INDEX IF NOT EXISTS \`${oldIndex}\` (\`rights\`, \`${item}\`, \`${holder}\`), DROP INDEX IF EXISTS \`${newIndex}\``,
      );
      if (await queryRunner.hasTable(`duplicate_${table}`)) {
        // Rows whose project, media or group was deleted since can't come back.
        await queryRunner.query(
          `INSERT IGNORE INTO \`${table}\` SELECT * FROM \`duplicate_${table}\``,
        );
        await queryRunner.query(`DROP TABLE \`duplicate_${table}\``);
      }
    }
  }
}
