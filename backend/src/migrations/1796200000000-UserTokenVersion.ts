import { MigrationInterface, QueryRunner } from 'typeorm';

export class UserTokenVersion1796200000000 implements MigrationInterface {
  name = 'UserTokenVersion1796200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`user\` ADD \`tokenVersion\` int NOT NULL DEFAULT '0'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`user\` DROP COLUMN \`tokenVersion\``,
    );
  }
}
