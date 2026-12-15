import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Broken link check: last known state of each linked manifest and media
 * (link_check), and the user's choice to get the daily mail (on by default).
 * Down drops both; the next run fills the table again.
 */
export class LinkCheck1797600000000 implements MigrationInterface {
  name = 'LinkCheck1797600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`link_check\` (\`id\` int NOT NULL AUTO_INCREMENT, \`resourceType\` enum ('manifest', 'media') NOT NULL, \`resourceId\` int NOT NULL, \`url\` varchar(2048) NOT NULL, \`status\` enum ('ok', 'suspect', 'broken') NOT NULL, \`problem\` enum ('unreachable', 'http_error', 'invalid', 'cors_blocked', 'mixed_content', 'media_unavailable') NULL, \`httpStatus\` smallint NULL, \`detail\` varchar(500) NULL, \`brokenMediaCount\` int NULL, \`consecutiveFailures\` int NOT NULL DEFAULT '0', \`lastCheckedAt\` datetime NULL, \`lastOkAt\` datetime NULL, \`brokenSince\` datetime NULL, \`notifiedAt\` datetime NULL, \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_e1c099f0c46cfd749cfe0a0414\` (\`status\`), UNIQUE INDEX \`IDX_cdb3e86e557e3cc546f2ed6244\` (\`resourceType\`, \`resourceId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`user\` ADD \`linkCheckMails\` tinyint NOT NULL DEFAULT 1`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`user\` DROP COLUMN \`linkCheckMails\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_cdb3e86e557e3cc546f2ed6244\` ON \`link_check\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_e1c099f0c46cfd749cfe0a0414\` ON \`link_check\``,
    );
    await queryRunner.query(`DROP TABLE \`link_check\``);
  }
}
