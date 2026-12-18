import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LinkGroupProjectModule } from '../LinkModules/link-group-project/link-group-project.module';
import { AnnotationEvent } from './entities/annotation-event.entity';
import { REALTIME_EVENT_SINK } from './realtime.contract';
import { RealtimeController } from './realtime.controller';
import { RealtimeEventService } from './realtime-event.service';
import { RealtimeGateway } from './realtime.gateway';

/**
 * Realtime annotation events: socket.io gateway, append-only event log and
 * catch-up endpoint (docs/realtime-events.md). TokenVersionModule and
 * SubscriptionCheckModule are global, so the gateway reaches them without
 * importing them here.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([AnnotationEvent]),
    // Rights checks. Circular at module level only, like the annotation
    // modules: LinkGroupProjectModule reaches back through AnnotationPageModule.
    forwardRef(() => LinkGroupProjectModule),
  ],
  controllers: [RealtimeController],
  providers: [
    RealtimeGateway,
    RealtimeEventService,
    // The event service reaches the gateway through this token, not through
    // a class import (circular import, see REALTIME_EVENT_SINK).
    { provide: REALTIME_EVENT_SINK, useExisting: RealtimeGateway },
  ],
  exports: [RealtimeEventService],
})
export class RealtimeModule {}
