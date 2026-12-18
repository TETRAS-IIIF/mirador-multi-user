import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LinkGroupProject } from '../LinkModules/link-group-project/entities/link-group-project.entity';
import { ProjectAccessService } from './project-access.service';

@Module({
  imports: [TypeOrmModule.forFeature([LinkGroupProject])],
  providers: [ProjectAccessService],
  exports: [ProjectAccessService],
})
export class ProjectAccessModule {}
