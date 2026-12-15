import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Publishing and Explore (root_repo_claude#37):
 * - `snapshot_content`: the snapshot workspace JSON and thumbnail, stored in
 *   the database and served by the backend instead of files on Caddy;
 * - Explore card, opt-in (`listed`) and admin `moderation` on `snapshot`;
 * - `snapshot_report`: visitors' reports, reviewed by admins.
 * Existing snapshots start unlisted and `ok`. Down drops all of it; the old
 * workspace.json files stay on disk until the move script deletes them.
 */
export class SnapshotPublishing1797400000000 implements MigrationInterface {
  name = 'SnapshotPublishing1797400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`snapshot_report\` (\`id\` int NOT NULL AUTO_INCREMENT, \`snapshotId\` int NOT NULL, \`reason\` enum ('copyright', 'inappropriate', 'other') NOT NULL, \`message\` text NULL, \`network\` varchar(64) NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`resolvedAt\` datetime(6) NULL, INDEX \`IDX_0d42c1d90960e4509d6280dce8\` (\`snapshotId\`), INDEX \`IDX_7ab8be54fe64ddc9bebbf9eba6\` (\`resolvedAt\`, \`createdAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`snapshot_content\` (\`snapshotId\` int NOT NULL, \`workspace\` longtext NOT NULL, \`size\` int NOT NULL, \`thumbnail\` mediumblob NULL, PRIMARY KEY (\`snapshotId\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` ADD \`description\` text NULL`,
    );
    await queryRunner.query(`ALTER TABLE \`snapshot\` ADD \`tags\` json NULL`);
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` ADD \`period\` varchar(255) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` ADD \`institution\` varchar(255) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` ADD \`authorName\` varchar(255) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` ADD \`rights\` varchar(512) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` ADD \`listed\` tinyint NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` ADD \`termsAcceptedAt\` timestamp NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` ADD \`publishedAt\` timestamp NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` ADD \`moderation\` enum ('ok', 'unlisted', 'taken_down') NOT NULL DEFAULT 'ok'`,
    );
    await queryRunner.query(
      `CREATE FULLTEXT INDEX \`IDX_01355f3eeb024974579875654f\` ON \`snapshot\` (\`title\`, \`description\`)`,
    );
    await queryRunner.query(
      `CREATE INDEX \`IDX_8653fe89ef9f1f90d9a8bf68c6\` ON \`snapshot\` (\`listed\`, \`moderation\`, \`publishedAt\`)`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot_report\` ADD CONSTRAINT \`FK_0d42c1d90960e4509d6280dce88\` FOREIGN KEY (\`snapshotId\`) REFERENCES \`snapshot\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot_content\` ADD CONSTRAINT \`FK_59795424d70b6fd30638cb5d54a\` FOREIGN KEY (\`snapshotId\`) REFERENCES \`snapshot\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`snapshot_content\` DROP FOREIGN KEY \`FK_59795424d70b6fd30638cb5d54a\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot_report\` DROP FOREIGN KEY \`FK_0d42c1d90960e4509d6280dce88\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_8653fe89ef9f1f90d9a8bf68c6\` ON \`snapshot\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_01355f3eeb024974579875654f\` ON \`snapshot\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` DROP COLUMN \`moderation\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` DROP COLUMN \`publishedAt\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` DROP COLUMN \`termsAcceptedAt\``,
    );
    await queryRunner.query(`ALTER TABLE \`snapshot\` DROP COLUMN \`listed\``);
    await queryRunner.query(`ALTER TABLE \`snapshot\` DROP COLUMN \`rights\``);
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` DROP COLUMN \`authorName\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` DROP COLUMN \`institution\``,
    );
    await queryRunner.query(`ALTER TABLE \`snapshot\` DROP COLUMN \`period\``);
    await queryRunner.query(`ALTER TABLE \`snapshot\` DROP COLUMN \`tags\``);
    await queryRunner.query(
      `ALTER TABLE \`snapshot\` DROP COLUMN \`description\``,
    );
    await queryRunner.query(`DROP TABLE \`snapshot_content\``);
    await queryRunner.query(
      `DROP INDEX \`IDX_7ab8be54fe64ddc9bebbf9eba6\` ON \`snapshot_report\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_0d42c1d90960e4509d6280dce8\` ON \`snapshot_report\``,
    );
    await queryRunner.query(`DROP TABLE \`snapshot_report\``);
  }
}
