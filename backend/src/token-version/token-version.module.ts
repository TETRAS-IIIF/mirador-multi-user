import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../BaseEntities/users/entities/user.entity';
import { TokenVersionService } from './token-version.service';

/** Global so the AuthGuard can reach the service from every module. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([User])],
  providers: [TokenVersionService],
  exports: [TokenVersionService],
})
export class TokenVersionModule {}
