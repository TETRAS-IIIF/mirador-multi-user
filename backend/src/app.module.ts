import { Logger, Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from './BaseEntities/users/users.module';
import { AuthModule } from './auth/auth.module';
import { LoginRequiredGuard } from './auth/login-required.guard';
import { ProjectModule } from './BaseEntities/project/project.module';
import { MediaModule } from './BaseEntities/media/media.module';
import { UserGroupModule } from './BaseEntities/user-group/user-group.module';
import { LinkGroupProjectModule } from './LinkModules/link-group-project/link-group-project.module';
import { LinkMediaGroupModule } from './LinkModules/link-media-group/link-media-group.module';
import { LinkUserGroupModule } from './LinkModules/link-user-group/link-user-group.module';
import { ManifestModule } from './BaseEntities/manifest/manifest.module';
import dbConfiguration from './config/db.config';
import { MailTransportModule } from './utils/email/mail-transport.module';
import { EmailServerModule } from './utils/email/email.module';
import { CustomLogger } from './utils/Logger/CustomLogger.service';
import { LinkManifestGroupModule } from './LinkModules/link-manifest-group/link-manifest-group.module';
import { EmailConfirmationModule } from './email-confirmation/email-confirmation.module';
import { UserManagementModule } from './user-management/user-management.module';
import { MetadataFormatModule } from './BaseEntities/metadata-format/metadata-format.module';
import { LinkMetadataFormatGroupModule } from './LinkModules/link-metadata-format-group/link-metadata-format-group.module';
import { MetadataModule } from './BaseEntities/metadata/metadata.module';
import { ImpersonationModule } from './impersonation/impersonation.module';
import { AnnotationPageModule } from './BaseEntities/annotation-page/annotation-page.module';
import { AnnotationModule } from './BaseEntities/annotation/annotation.module';
import { SnapshotModule } from './BaseEntities/snapshot/snapshot.module';
import { SettingsModule } from './BaseEntities/setting/setting.module';
import { PublishPolicyModule } from './publish-policy/publish-policy.module';
import { DatabaseModule } from './BaseEntities/database/database.module';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { throttlerOptions } from './config/throttle';
import { BillingModule } from './billing/billing.module';
import { PlansModule } from './plans/plans.module';
import { SubscriptionCheckModule } from './subscription-check/subscription-check.module';
import { TokenVersionModule } from './token-version/token-version.module';
import { ApiTokenModule } from './api-token/api-token.module';
import { LoginHistoryModule } from './login-history/login-history.module';
import { DataExportModule } from './data-export/data-export.module';
import { IiifImageAuthModule } from './iiif-image-auth/iiif-image-auth.module';
import { ExploreModule } from './explore/explore.module';
import { ModerationModule } from './moderation/moderation.module';
import { LinkCheckModule } from './link-check/link-check.module';
import { RealtimeModule } from './realtime/realtime.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [dbConfiguration],
    }),
    ThrottlerModule.forRoot(throttlerOptions()),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],

      useFactory: (configService: ConfigService) => ({
        ...configService.get('database'),
      }),
    }),
    MailTransportModule,
    UsersModule,
    AuthModule,
    ProjectModule,
    MediaModule,
    UserGroupModule,
    LinkGroupProjectModule,
    LinkMediaGroupModule,
    LinkUserGroupModule,
    LinkManifestGroupModule,
    ManifestModule,
    EmailServerModule,
    EmailConfirmationModule,
    UserManagementModule,
    MetadataFormatModule,
    LinkMetadataFormatGroupModule,
    MetadataModule,
    ImpersonationModule,
    AnnotationPageModule,
    AnnotationModule,
    SnapshotModule,
    SettingsModule,
    PublishPolicyModule,
    DatabaseModule,
    SubscriptionCheckModule,
    PlansModule,
    BillingModule,
    TokenVersionModule,
    ApiTokenModule,
    LoginHistoryModule,
    DataExportModule,
    IiifImageAuthModule,
    ExploreModule,
    ModerationModule,
    LinkCheckModule,
    RealtimeModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // After the rate limit, so that refused requests count too.
    { provide: APP_GUARD, useClass: LoginRequiredGuard },
    {
      provide: Logger,
      useClass: CustomLogger,
    },
  ],
})
export class AppModule {}
