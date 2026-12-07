import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { promises as fsp } from 'fs';
import { Repository } from 'typeorm';
import { Manifest } from '../manifest/entities/manifest.entity';
import { manifestOrigin } from '../../enum/origins';
import { inUploadFolder } from '../../utils/upload-folder';
import { CustomLogger } from '../../utils/Logger/CustomLogger.service';
import {
  formatJson,
  jsonStyle,
  parseJson,
  writeFileAtomic,
} from '../../manifest-image-services/files';
import { MetadataValues, writeMetadataIntoManifest } from './manifest-metadata';

export type ManifestFileStatus =
  { status: 'written' | 'unchanged' } | { status: 'skipped'; reason: string };

/**
 * Writes metadata into a manifest file (see writeMetadataIntoManifest).
 * Without `apply`, only says what would happen. The file keeps its layout.
 */
export async function writeMetadataIntoManifestFile(
  file: string,
  fields: unknown,
  values: MetadataValues,
  previous: MetadataValues,
  apply = true,
): Promise<ManifestFileStatus> {
  const text = await fsp.readFile(file, 'utf8');
  let manifest: unknown;
  try {
    manifest = parseJson(text);
  } catch {
    return { status: 'skipped', reason: 'not JSON' };
  }
  const result = writeMetadataIntoManifest(manifest, fields, values, previous);
  if (result.skipped) return { status: 'skipped', reason: result.skipped };
  if (!result.changed) return { status: 'unchanged' };
  if (apply) {
    await writeFileAtomic(file, formatJson(result.json, jsonStyle(text)));
  }
  return { status: 'written' };
}

/**
 * Keeps the `metadata` of the manifests MMU hosts (uploaded or created) in
 * step with the metadata saved in MMU. Linked manifests are never changed.
 */
@Injectable()
export class ManifestMetadataWriter {
  private readonly logger = new CustomLogger();

  constructor(
    @InjectRepository(Manifest)
    private readonly manifestRepository: Repository<Manifest>,
  ) {}

  /**
   * Writes the values of a format into a hosted manifest. Never throws:
   * the metadata is saved in MMU even when the file cannot be changed.
   */
  async write(
    manifestId: number,
    fields: unknown,
    values: MetadataValues,
    previous: MetadataValues,
  ): Promise<ManifestFileStatus> {
    try {
      const manifest = await this.manifestRepository.findOne({
        where: { id: manifestId },
      });
      if (!manifest) return { status: 'skipped', reason: 'no such manifest' };
      if (manifest.origin === manifestOrigin.LINK || !manifest.path) {
        return { status: 'skipped', reason: 'linked manifest' };
      }
      const file = inUploadFolder(manifest.hash ?? '', manifest.path);
      const result = await writeMetadataIntoManifestFile(
        file,
        fields,
        values,
        previous,
      );
      if (result.status === 'skipped') {
        this.logger.warn(
          `Metadata of manifest ${manifestId} not written into its file: ${result.reason}`,
        );
      }
      return result;
    } catch (error) {
      this.logger.error(
        `Metadata of manifest ${manifestId} not written into its file: ${error.message}`,
        error.stack,
      );
      return { status: 'skipped', reason: 'file error' };
    }
  }
}
