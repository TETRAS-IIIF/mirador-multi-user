import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Personal access tokens (settings > API): only the SHA-256 of each token is
 * stored. Deleted with their user. Down drops them: scripts using them stop.
 */
export class ApiTokens1797000000000 implements MigrationInterface {
  name = 'ApiTokens1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`api_token\` (\`id\` int NOT NULL AUTO_INCREMENT, \`userId\` int NOT NULL, \`name\` varchar(100) NOT NULL, \`tokenHash\` char(64) NOT NULL, \`prefix\` varchar(16) NOT NULL, \`scope\` enum ('read', 'write') NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`lastUsedAt\` datetime NULL, \`expiresAt\` datetime NULL, INDEX \`IDX_cbfc4e2b85b78207afb0b2d7fb\` (\`userId\`), UNIQUE INDEX \`IDX_b8d5076cd3f3572829943b3f8a\` (\`tokenHash\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`api_token\` ADD CONSTRAINT \`FK_cbfc4e2b85b78207afb0b2d7fbc\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`api_token\` DROP FOREIGN KEY \`FK_cbfc4e2b85b78207afb0b2d7fbc\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_b8d5076cd3f3572829943b3f8a\` ON \`api_token\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_cbfc4e2b85b78207afb0b2d7fb\` ON \`api_token\``,
    );
    await queryRunner.query(`DROP TABLE \`api_token\``);
  }
}
