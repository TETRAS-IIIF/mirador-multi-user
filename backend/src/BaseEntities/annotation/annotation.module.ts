import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Annotation } from './entities/annotation.entity';
import { AnnotationBatch } from './entities/annotation-batch.entity';
import { AnnotationRejection } from './entities/annotation-rejection.entity';
import { AnnotationPage } from '../annotation-page/entities/annotation-page.entity';
import { AnnotationService } from './annotation.service';
import { AnnotationController } from './annotation.controller';
import { AnnotationBatchController } from './annotation-batch.controller';
import { ProjectAccessModule } from '../../project-access/project-access.module';
import { RealtimeModule } from '../../realtime/realtime.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Annotation,
      AnnotationBatch,
      AnnotationPage,
      AnnotationRejection,
    ]),
    ProjectAccessModule,
    // Event log and broadcasting of every annotation and batch change.
    RealtimeModule,
  ],
  controllers: [AnnotationController, AnnotationBatchController],
  providers: [AnnotationService],
  exports: [AnnotationService],
})
export class AnnotationModule {}
