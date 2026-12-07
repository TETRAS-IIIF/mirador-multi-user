import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { AnnotationBatchStatus } from '../entities/annotation-batch.entity';

export class CreateAnnotationBatchDto {
  @IsInt()
  projectId: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  kind: string;

  /** Name shown to people. Trimmed; empty means none. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  scope?: any;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  model: string;

  @IsOptional()
  @IsString()
  instructions?: string;
}

export class UpdateAnnotationBatchDto {
  /** New name. Trimmed; an empty string clears it. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsIn(Object.values(AnnotationBatchStatus))
  status?: AnnotationBatchStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  inputTokens?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  outputTokens?: number;
}
