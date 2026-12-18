import { Module } from '@nestjs/common';
import { LinkGroupProjectService } from './link-group-project.service';
import { LinkGroupProjectController } from './link-group-project.controller';
import { Project } from '../../BaseEntities/project/entities/project.entity';
import { UserGroup } from '../../BaseEntities/user-group/entities/user-group.entity';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LinkGroupProject } from './entities/link-group-project.entity';
import { ProjectModule } from '../../BaseEntities/project/project.module';
import { UserGroupModule } from '../../BaseEntities/user-group/user-group.module';
import { LinkUserGroupModule } from '../link-user-group/link-user-group.module';
import { SnapshotModule } from '../../BaseEntities/snapshot/snapshot.module';
import { AnnotationPageModule } from '../../BaseEntities/annotation-page/annotation-page.module';
import { ProjectAccessModule } from '../../project-access/project-access.module';
import { MetadataModule } from '../../BaseEntities/metadata/metadata.module';

@Module({
  exports: [LinkGroupProjectService],
  imports: [
    TypeOrmModule.forFeature([LinkGroupProject, Project, UserGroup]),
    ProjectModule,
    UserGroupModule,
    LinkUserGroupModule,
    SnapshotModule,
    AnnotationPageModule,
    MetadataModule,
    ProjectAccessModule,
  ],
  controllers: [LinkGroupProjectController],
  providers: [LinkGroupProjectService],
})
export class LinkGroupProjectModule {}
