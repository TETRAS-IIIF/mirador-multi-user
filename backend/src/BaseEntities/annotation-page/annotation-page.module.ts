import { Module } from '@nestjs/common';
import { AnnotationPageService } from './annotation-page.service';
import { AnnotationPageController } from './annotation-page.controller';
import { ProjectAccessModule } from '../../project-access/project-access.module';
import { AnnotationModule } from '../annotation/annotation.module';

@Module({
  controllers: [AnnotationPageController],
  providers: [AnnotationPageService],
  imports: [
    // Annotations are stored as rows; this module is the page-level view.
    AnnotationModule,
    ProjectAccessModule,
  ],
  exports: [AnnotationPageService],
})
export class AnnotationPageModule {}
