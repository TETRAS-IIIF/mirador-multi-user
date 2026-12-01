// auth.module.ts
import { forwardRef, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { UsersModule } from '../BaseEntities/users/users.module';
import { JwtModule } from '@nestjs/jwt';
import { EmailServerService } from '../utils/email/email.service';
import { ImpersonationModule } from '../impersonation/impersonation.module';
import { LinkUserGroupModule } from '../LinkModules/link-user-group/link-user-group.module';
import { SettingsModule } from '../BaseEntities/setting/setting.module';
import { jwtExpiresIn } from './utils';

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET,
      signOptions: { expiresIn: jwtExpiresIn() },
    }),
    UsersModule,
    ImpersonationModule,
    LinkUserGroupModule,
    forwardRef(() => SettingsModule),
  ],
  controllers: [AuthController],
  providers: [AuthService, EmailServerService],
  exports: [AuthService],
})
export class AuthModule {}
