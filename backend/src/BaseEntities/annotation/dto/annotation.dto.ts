import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  AnnotationOrigin,
  AnnotationStatus,
} from '../entities/annotation.entity';
import { RejectionReason } from '../entities/annotation-rejection.entity';
import { REVIEW_ACTIONS, ReviewAction } from '../review-actions';

export class CreateAnnotationDto {
  @IsInt()
  projectId: number;

  /** Canvas page id, e.g. `<canvasId>/annotationPage`. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  annotationPageId: string;

  /** W3C annotation. `content.id` becomes the annotation id. */
  @IsObject()
  content: Record<string, any>;

  @IsOptional()
  @IsIn(Object.values(AnnotationStatus))
  status?: AnnotationStatus;

  @IsOptional()
  @IsIn(Object.values(AnnotationOrigin))
  origin?: AnnotationOrigin;

  @IsOptional()
  @IsInt()
  batchId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  model?: string;
}

export class UpdateAnnotationDto {
  @IsOptional()
  @IsObject()
  content?: Record<string, any>;

  /** `published` on a draft accepts it. */
  @IsOptional()
  @IsIn(Object.values(AnnotationStatus))
  status?: AnnotationStatus;

  /**
   * The `mmu:version` the client loaded. When the annotation has changed
   * since (someone else saved it), the update is refused with 409.
   */
  @IsOptional()
  @IsString()
  expectedVersion?: string;
}

/** Parsed from the query string by the controller. */
export interface AnnotationFilterDto {
  projectId: number;
  annotationPageId?: string;
  status?: AnnotationStatus;
  origin?: AnnotationOrigin;
  batchId?: number;
}

/** Body of `POST /annotation/:projectId/:annotationId/unaccept`. */
export class UnacceptAnnotationDto {
  /** The `mmu:version` returned by the accept; 409 if it moved since. */
  @IsOptional()
  @IsString()
  expectedVersion?: string;
}

/** Most annotations one review-actions request may touch. */
export const MAX_REVIEW_ACTION_IDS = 500;

/** Body of `POST /annotation/review-actions`. */
export class ReviewActionsDto {
  @IsInt()
  projectId: number;

  @IsIn(REVIEW_ACTIONS)
  action: ReviewAction;

  /** W3C ids of the annotations, all in `projectId`. */
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_REVIEW_ACTION_IDS)
  @IsString({ each: true })
  ids: string[];

  /** reject / delete of assistant drafts: what was wrong. */
  @IsOptional()
  @IsIn(Object.values(RejectionReason))
  reason?: RejectionReason;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;

  /** unaccept: `mmu:version` per id, as returned by the accept. */
  @IsOptional()
  @IsObject()
  expectedVersions?: Record<string, string>;
}
