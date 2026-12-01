import {
  Allow,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateProjectDto {
  @IsNotEmpty()
  @IsString()
  title: string;

  /** Mirador workspace, stored as sent. */
  @IsOptional()
  @IsObject()
  userWorkspace?: any;

  @Allow()
  ownerId: number;

  @IsObject()
  metadata: any;

  @IsOptional()
  description?: string;

  @IsOptional()
  thumbnailUrl?: string;
}
