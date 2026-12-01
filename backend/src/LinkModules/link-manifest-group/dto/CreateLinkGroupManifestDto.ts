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
  @IsOptional()
  url?: string;

  /** The frontend sends the URL here too. */
  @IsOptional()
  path?: string;

  @IsOptional()
  title?: string;

  /** Ignored: the creator is the caller. */
  @IsOptional()
  idCreator?: number;
}
