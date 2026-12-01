import { IsEnum, IsNotEmpty, IsOptional } from 'class-validator';
import { ManifestGroupRights } from '../../../enum/rights';
import { Manifest } from '../../../BaseEntities/manifest/entities/manifest.entity';

export class CreateLinkGroupManifestDto {
  @IsEnum(ManifestGroupRights)
  @IsNotEmpty()
  rights: ManifestGroupRights;

  @IsOptional()
  manifest: Manifest;

  /** URL of the manifest. */
  url?: string;

  /** The frontend sends the URL here too. */
  path?: string;

  title?: string;

  /** Ignored: the creator is the caller. */
  @IsOptional()
  idCreator?: number;
}
