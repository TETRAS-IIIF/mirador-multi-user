import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Snapshot } from '../BaseEntities/snapshot/entities/snapshot.entity';
import { SnapshotReport } from '../BaseEntities/snapshot/entities/snapshot-report.entity';
import { SnapshotModule } from '../BaseEntities/snapshot/snapshot.module';
import { ModerationService } from './moderation.service';
import { ModerationController } from './moderation.controller';
import { SnapshotReportController } from './snapshot-report.controller';

/** Visitor reports and admin moderation of published snapshots. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Snapshot, SnapshotReport]),
    SnapshotModule,
  ],
  controllers: [SnapshotReportController, ModerationController],
  providers: [ModerationService],
})
export class ModerationModule {}
