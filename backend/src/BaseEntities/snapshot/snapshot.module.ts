import { Module } from '@nestjs/common';
import { SnapshotService } from './snapshot.service';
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
  providers: [SnapshotService],
  controllers: [],
  exports: [SnapshotService],
})
export class SnapshotModule {}
