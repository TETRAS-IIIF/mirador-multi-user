import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Account suspension by an admin (`user.suspendedAt`). Null for every
 * existing account, which stays active. Idempotent.
 */
export class UserSuspendedAt1797000000000 implements MigrationInterface {
  name = 'UserSuspendedAt1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`user\` ADD COLUMN IF NOT EXISTS \`suspendedAt\` datetime NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`user\` DROP COLUMN IF EXISTS \`suspendedAt\``,
    );
  }
}
