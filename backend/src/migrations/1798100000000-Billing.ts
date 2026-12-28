import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Who has which plan (billing): the Stripe customer and subscription of a
 * user, and the plan an administrator gave them. Created empty: a user without
 * a row has the Free plan, so everyone starts on Free. Down drops the table;
 * the subscriptions themselves stay in Stripe.
 */
export class Billing1798100000000 implements MigrationInterface {
  name = 'Billing1798100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`billing\` (\`userId\` int NOT NULL, \`stripeCustomerId\` varchar(255) NULL, \`stripeSubscriptionId\` varchar(255) NULL, \`plan\` enum ('pro', 'max') NULL, \`status\` varchar(32) NULL, \`periodEnd\` datetime NULL, \`endsAt\` datetime NULL, \`grantedPlan\` enum ('pro', 'max') NULL, \`grantedUntil\` datetime NULL, UNIQUE INDEX \`IDX_billing_stripe_customer_id\` (\`stripeCustomerId\`), PRIMARY KEY (\`userId\`), CONSTRAINT \`FK_billing_user\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`billing\``);
  }
}
