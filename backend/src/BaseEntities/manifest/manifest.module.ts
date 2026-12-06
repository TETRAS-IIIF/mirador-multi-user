import { Module } from '@nestjs/common';
import { ManifestService } from './manifest.service';
import { ManifestController } from './manifest.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LinkUserGroupModule } from '../../LinkModules/link-user-group/link-user-group.module';
import { Manifest } from './entities/manifest.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Manifest]), LinkUserGroupModule],
  controllers: [ManifestController],
  providers: [ManifestService],
  exports: [ManifestService],
})
export class ManifestModule {}
