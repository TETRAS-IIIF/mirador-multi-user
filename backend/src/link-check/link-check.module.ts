import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { LinkCheck } from './entities/link-check.entity';
import { Manifest } from '../BaseEntities/manifest/entities/manifest.entity';
import { Media } from '../BaseEntities/media/entities/media.entity';
import { User } from '../BaseEntities/users/entities/user.entity';
import { LinkManifestGroupModule } from '../LinkModules/link-manifest-group/link-manifest-group.module';
import { LinkMediaGroupModule } from '../LinkModules/link-media-group/link-media-group.module';
import { EmailServerModule } from '../utils/email/email.module';
import { LinkCheckService } from './link-check.service';
import { LinkCheckController } from './link-check.controller';
import { LinkCheckScheduler } from './link-check.scheduler';

/** Daily check of linked manifests and media (see ENVIRONMENT.md). */
@Module({
  imports: [
    ScheduleModule.forRoot(),
    TypeOrmModule.forFeature([LinkCheck, Manifest, Media, User]),
    LinkManifestGroupModule,
    LinkMediaGroupModule,
    EmailServerModule,
  ],
  controllers: [LinkCheckController],
  providers: [LinkCheckService, LinkCheckScheduler],
  exports: [LinkCheckService],
})
export class LinkCheckModule {}
