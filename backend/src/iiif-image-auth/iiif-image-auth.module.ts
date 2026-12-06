import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Media } from '../BaseEntities/media/entities/media.entity';
import { Manifest } from '../BaseEntities/manifest/entities/manifest.entity';
import { MediaAccessService } from './media-access.service';
import {
  ImageTokenController,
  MediaAccessController,
} from './media-access.controller';

/**
 * Optional access control of the IIIF Image server (IIIF_IMAGE_AUTH, see
 * cantaloupe/README.md): image tokens for users, access checks for
 * Cantaloupe.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Media, Manifest])],
  controllers: [MediaAccessController, ImageTokenController],
  providers: [MediaAccessService],
})
export class IiifImageAuthModule {}
