import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateMetadataDto } from './dto/create-metadata.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Metadata } from './entities/metadata.entity';
import { Repository } from 'typeorm';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import { LinkMetadataFormatGroupService } from '../../LinkModules/link-metadata-format-group/link-metadata-format-group.service';
import { ObjectTypes } from '../../enum/ObjectTypes';
import { ManifestMetadataWriter } from './manifest-metadata-writer.service';

/** Terms of a metadata format (its `metadata` lists the fields). */
export function formatTerms(format: { metadata?: unknown }): Set<string> {
  const fields = Array.isArray(format.metadata) ? format.metadata : [];
  return new Set(
    fields
      .map((field) => (field as { term?: unknown })?.term)
      .filter((term): term is string => typeof term === 'string'),
  );
}

/**
 * Metadata is an object of term → text. With `terms`, only the format's
 * terms are accepted (used for the assistant).
 */
export function checkMetadataValues(
  metadata: unknown,
  terms: Set<string> | null,
) {
  if (metadata === null || metadata === undefined) return;
  if (typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new BadRequestException('metadata must be an object of term: text.');
  }
  const entries = Object.entries(metadata as Record<string, unknown>);
  const notText = entries
    .filter(([, value]) => value !== null && typeof value !== 'string')
    .map(([term]) => term);
  if (notText.length) {
    throw new BadRequestException(
      `metadata values must be text: ${notText.join(', ')}`,
    );
  }
  if (terms) {
    const unknown = entries
      .map(([term]) => term)
      .filter((term) => !terms.has(term));
    if (unknown.length) {
      throw new BadRequestException(
        `Not in the metadata format: ${unknown.join(', ')}`,
      );
    }
  }
}

@Injectable()
export class MetadataService {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(Metadata)
    private readonly metadataRepository: Repository<Metadata>,
    private readonly linkMetadataFormatGroup: LinkMetadataFormatGroupService,
    private readonly manifestMetadata: ManifestMetadataWriter,
  ) {}

  async create(
    createMetadataDto: CreateMetadataDto,
    options: { strictTerms?: boolean } = {},
  ) {
    try {
      const format =
        await this.linkMetadataFormatGroup.findMetadataFormatWithTitle(
          createMetadataDto.metadataFormatTitle,
          createMetadataDto.ownerId,
        );
      if (!format) {
        throw new NotFoundException(
          `Metadata format with title '${createMetadataDto.metadataFormatTitle}' not found for user ID ${createMetadataDto.ownerId}.`,
        );
      }
      checkMetadataValues(
        createMetadataDto.metadata,
        options.strictTerms ? formatTerms(format) : null,
      );

      const isManifest = createMetadataDto.objectTypes === ObjectTypes.MANIFEST;
      // Values saved before, to remove from the manifest a term emptied.
      const previous = isManifest
        ? await this.metadataRepository.findOne({
            where: {
              objectType: createMetadataDto.objectTypes,
              objectId: createMetadataDto.objectId,
              metadataFormat: { id: format.id },
            },
          })
        : null;

      const metadata = this.metadataRepository.create({
        objectType: createMetadataDto.objectTypes,
        objectId: createMetadataDto.objectId,
        metadataFormat: format,
        metadata: createMetadataDto.metadata,
      });
      const saved = await this.metadataRepository.upsert(metadata, {
        conflictPaths: ['objectType', 'objectId', 'metadataFormat'],
      });
      if (isManifest) {
        // Hosted manifests show it in their IIIF `metadata`.
        await this.manifestMetadata.write(
          createMetadataDto.objectId,
          format.metadata,
          createMetadataDto.metadata,
          previous?.metadata,
        );
      }
      return saved;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(
        `an error occurred while creating metadata, ${error.message}`,
      );
    }
  }

  async getMetadataForObjectId(objectType: ObjectTypes, objectId: number) {
    try {
      const metadatas = await this.metadataRepository.find({
        where: { objectType: objectType, objectId: objectId },
        relations: { metadataFormat: true },
      });
      return metadatas.map((item) => ({
        metadata: item.metadata,
        title: item.metadataFormat.title,
        metadataFormat: item.metadataFormat,
      }));
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while looking for metadata with id: ${objectId} and type : ${objectType}, ${error.message}`,
      );
    }
  }

  async duplicateMetadata(
    objectType: ObjectTypes,
    objectToDuplicateId: number,
    newObjectId: number,
  ) {
    try {
      const metadataToDuplicate = await this.getMetadataForObjectId(
        objectType,
        objectToDuplicateId,
      );
      // Nothing filled in yet: nothing to copy.
      if (metadataToDuplicate.length === 0) return null;

      const metadata = this.metadataRepository.create({
        objectType: objectType,
        objectId: newObjectId,
        metadataFormat: metadataToDuplicate[0].metadataFormat,
        metadata: metadataToDuplicate[0].metadata,
      });
      const duplicatedMetadata = await this.metadataRepository.upsert(
        metadata,
        {
          conflictPaths: ['objectType', 'objectId', 'metadataFormat'],
        },
      );

      return this.metadataRepository.findOne({
        where: { id: duplicatedMetadata.identifiers[0].id },
      });
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred while duplicating for metadata with id: ${objectToDuplicateId} and type : ${objectType} for new objectId : ${newObjectId}, ${error.message}`,
      );
    }
  }
}
