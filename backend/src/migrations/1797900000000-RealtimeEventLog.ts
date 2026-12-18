import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Realtime event log (annotation_event): the append-only log behind the
 * socket events and the GET /realtime/events catch-up endpoint. One row per
 * annotation or batch change, deletes included (tombstones). Existing
 * installations start logging from this migration onwards; there is nothing
 * to backfill. Down drops the log; the socket events keep working but
 * catch-up answers empty until the migration is re-applied.
 */
export class RealtimeEventLog1797900000000 implements MigrationInterface {
  name = 'RealtimeEventLog1797900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`annotation_event\` (\`id\` int NOT NULL AUTO_INCREMENT, \`projectId\` int NOT NULL, \`kind\` varchar(16) NOT NULL, \`visibility\` varchar(8) NOT NULL DEFAULT 'all', \`annotationPageId\` varchar(512) NULL, \`annotationId\` varchar(512) NULL, \`batchId\` int NULL, \`action\` varchar(32) NOT NULL, \`origin\` varchar(8) NOT NULL, \`byId\` int NOT NULL, \`byName\` varchar(300) NULL, \`payload\` json NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`IDX_annotation_event_project_id\` (\`projectId\`, \`id\`), PRIMARY KEY (\`id\`), CONSTRAINT \`FK_annotation_event_project\` FOREIGN KEY (\`projectId\`) REFERENCES \`project\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`annotation_event\``);
  }
}
