import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Login history (settings > Security): the latest successful logins of each
 * user, with a truncated IP. Deleted with their user. Down drops the history.
 */
export class LoginHistory1797100000000 implements MigrationInterface {
  name = 'LoginHistory1797100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`login_event\` (\`id\` int NOT NULL AUTO_INCREMENT, \`userId\` int NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`method\` enum ('password', 'oidc') NOT NULL, \`network\` varchar(64) NULL, \`userAgent\` varchar(255) NULL, INDEX \`IDX_16a7169cdd6389394daa169b9b\` (\`userId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`login_event\` ADD CONSTRAINT \`FK_16a7169cdd6389394daa169b9bc\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`login_event\` DROP FOREIGN KEY \`FK_16a7169cdd6389394daa169b9bc\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_16a7169cdd6389394daa169b9b\` ON \`login_event\``,
    );
    await queryRunner.query(`DROP TABLE \`login_event\``);
  }
}
