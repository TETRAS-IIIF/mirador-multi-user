import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Snapshot } from '../BaseEntities/snapshot/entities/snapshot.entity';
import { SnapshotContent } from '../BaseEntities/snapshot/entities/snapshot-content.entity';
import { Project } from '../BaseEntities/project/entities/project.entity';
import { LinkGroupProjectModule } from '../LinkModules/link-group-project/link-group-project.module';
import { MetadataModule } from '../BaseEntities/metadata/metadata.module';
import { ExploreController } from './explore.controller';
import { ExploreService } from './explore.service';
import { SnapshotCardService } from './snapshot-card.service';

/** Explore: public listing and the owner's snapshot cards. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Snapshot, SnapshotContent, Project]),
    LinkGroupProjectModule,
    MetadataModule,
  ],
  controllers: [ExploreController],
  providers: [ExploreService, SnapshotCardService],
})
export class ExploreModule {}
