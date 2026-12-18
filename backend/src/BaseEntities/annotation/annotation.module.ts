import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Annotation } from './entities/annotation.entity';
import { AnnotationBatch } from './entities/annotation-batch.entity';
import { AnnotationRejection } from './entities/annotation-rejection.entity';
import { AnnotationPage } from '../annotation-page/entities/annotation-page.entity';
import { AnnotationService } from './annotation.service';
import { AnnotationController } from './annotation.controller';
import { AnnotationBatchController } from './annotation-batch.controller';
import { LinkGroupProjectModule } from '../../LinkModules/link-group-project/link-group-project.module';
import { RealtimeModule } from '../../realtime/realtime.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Annotation,
      AnnotationBatch,
      AnnotationPage,
      AnnotationRejection,
    ]),
    // Rights checks; LinkGroupProjectModule reaches back here through
    // AnnotationPageModule for snapshots.
    forwardRef(() => LinkGroupProjectModule),
    // Event log and broadcasting of every annotation and batch change.
    forwardRef(() => RealtimeModule),
  ],
  controllers: [AnnotationController, AnnotationBatchController],
  providers: [AnnotationService],
  exports: [AnnotationService],
})
export class AnnotationModule {}
