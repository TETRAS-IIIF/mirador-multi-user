import { MigrationInterface, QueryRunner } from 'typeorm';

/** Deleting a user also deletes their impersonation rows (as target or as admin). */
export class ImpersonationCascadeOnUserDelete1796100000000 implements MigrationInterface {
  name = 'ImpersonationCascadeOnUserDelete1796100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.setOnDelete(queryRunner, 'CASCADE');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.setOnDelete(queryRunner, 'NO ACTION');
  }

  private async setOnDelete(
    queryRunner: QueryRunner,
    onDelete: 'CASCADE' | 'NO ACTION',
  ): Promise<void> {
    const foreignKeys = [
      ['FK_7bb39f43038290f441b7bd557ad', 'user_id'],
      ['FK_4f2279f572bda9afd47e6508cf6', 'admin_user_id'],
    ];
    for (const [name, column] of foreignKeys) {
      await queryRunner.query(
        `ALTER TABLE \`impersonations\` DROP FOREIGN KEY \`${name}\``,
      );
      await queryRunner.query(
        `ALTER TABLE \`impersonations\` ADD CONSTRAINT \`${name}\` FOREIGN KEY (\`${column}\`) REFERENCES \`user\`(\`id\`) ON DELETE ${onDelete} ON UPDATE NO ACTION`,
      );
    }
  }
}
