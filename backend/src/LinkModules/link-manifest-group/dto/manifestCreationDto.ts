import { IsObject, IsOptional, IsString } from 'class-validator';

export class manifestCreationDto {
  /** Ignored: the creator is the caller. */
  @IsOptional()
  idCreator?: number;
  @IsString()
  manifestThumbnail: string;
  @IsObject()
  processedManifest: any;
  @IsString()
  title: string;
  hash: string;
}
