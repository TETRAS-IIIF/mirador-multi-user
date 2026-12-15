import { Module } from '@nestjs/common';
import { SnapshotService } from './snapshot.service';
import { SnapshotPublicService } from './snapshot-public.service';
import { SnapshotPublicController } from './snapshot-public.controller';
import { Snapshot } from './entities/snapshot.entity';
import { SnapshotContent } from './entities/snapshot-content.entity';
import { SnapshotReport } from './entities/snapshot-report.entity';
import { Project } from '../project/entities/project.entity';
import { TypeOrmModule } from '@nestjs/typeorm';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Snapshot,
      SnapshotContent,
      SnapshotReport,
      Project,
    ]),
  ],
  providers: [SnapshotService, SnapshotPublicService],
  controllers: [SnapshotPublicController],
  exports: [SnapshotService, SnapshotPublicService],
})
export class SnapshotModule {}
