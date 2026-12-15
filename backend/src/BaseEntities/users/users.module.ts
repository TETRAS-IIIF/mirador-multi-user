import { forwardRef, Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { UserGroup } from '../user-group/entities/user-group.entity';
import { LinkUserGroup } from '../../LinkModules/link-user-group/entities/link-user-group.entity';
import { UserGroupModule } from '../user-group/user-group.module';
import { EmailServerService } from '../../utils/email/email.service';
import { UserUsageController } from './user-usage.controller';
import { UserUsageService } from './user-usage.service';

@Module({
  exports: [UsersService],
  imports: [
    TypeOrmModule.forFeature([User, UserGroup, LinkUserGroup]),
    forwardRef(() => UserGroupModule),
  ],
  controllers: [UsersController, UserUsageController],
  providers: [UsersService, EmailServerService, UserUsageService],
})
export class UsersModule {}
