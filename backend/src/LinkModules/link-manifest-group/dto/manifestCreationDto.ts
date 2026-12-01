import { IsNumber, IsObject, IsString } from 'class-validator';

export class manifestCreationDto {
  @IsNumber()
  idCreator: number;
  @IsString()
  manifestThumbnail: string;
  @IsObject()
  processedManifest: any;
  @IsString()
  title: string;
  /** Set by MediaInterceptor before validation, not by the client. */
  @IsString()
  hash: string;
}
