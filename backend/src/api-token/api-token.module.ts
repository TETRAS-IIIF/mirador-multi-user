import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiToken } from './entities/api-token.entity';
import { User } from '../BaseEntities/users/entities/user.entity';
import { ApiTokenService } from './api-token.service';
import { ApiTokenController } from './api-token.controller';

/** Global so the AuthGuard can reach the service from every module. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([ApiToken, User])],
  controllers: [ApiTokenController],
  providers: [ApiTokenService],
  exports: [ApiTokenService],
})
export class ApiTokenModule {}
