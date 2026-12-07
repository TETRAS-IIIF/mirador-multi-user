import { Module } from '@nestjs/common';
import { MetadataService } from './metadata.service';
import { MetadataController } from './metadata.controller';
import { MetadataAccessService } from './metadata-access.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Metadata } from './entities/metadata.entity';
import { Manifest } from '../manifest/entities/manifest.entity';
import { ManifestMetadataWriter } from './manifest-metadata-writer.service';
import { LinkMetadataFormatGroupModule } from '../../LinkModules/link-metadata-format-group/link-metadata-format-group.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Metadata, Manifest]),
    LinkMetadataFormatGroupModule,
  ],
  controllers: [MetadataController],
  providers: [MetadataService, MetadataAccessService, ManifestMetadataWriter],
  exports: [MetadataService],
})
export class MetadataModule {}
