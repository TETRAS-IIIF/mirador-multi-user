import { BadRequestException } from '@nestjs/common';
import {
  AnnotationOrigin,
  AnnotationStatus,
} from '../entities/annotation.entity';

/** Projects the caller may read, and those where they may also see drafts. */
export interface AnnotationSearchScope {
  readable: number[];
  writable: number[];
}

export const SEARCH_SORTS = [
  'date',
  'updated',
  'creator',
  'project',
  'status',
  'confidence',
] as const;

/** `confidence` filter values: a level, or `unknown` (not rated). */
export const CONFIDENCE_FILTERS = ['low', 'medium', 'high', 'unknown'] as const;
export type ConfidenceFilter = (typeof CONFIDENCE_FILTERS)[number];

export interface AnnotationSearchDto {
  projectIds?: number[];
  status?: AnnotationStatus;
  origin?: AnnotationOrigin;
  batchIds?: number[];
  models?: string[];
  creators?: string[];
  tags?: string[];
  canvases?: string[];
  q?: string;
  uncertain?: boolean;
  /** Only annotations that cite web pages. */
  hasSources?: boolean;
  confidence?: ConfidenceFilter[];
  editedByHuman?: boolean;
  dateFrom?: Date;
  dateTo?: Date;
  sort?: (typeof SEARCH_SORTS)[number];
  order?: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export const MAX_PAGE_SIZE = 200;
const MAX_VALUES = 100;

/** `?tag=a&tag=b` or `?tag=a,b`; values may not contain commas then. */
const list = (value: unknown): string[] | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const values = (Array.isArray(value) ? value : [value]).map(String);
  const out = values.filter((v) => v !== '');
  if (out.length > MAX_VALUES) {
    throw new BadRequestException(`At most ${MAX_VALUES} values per filter`);
  }
  return out.length ? out : undefined;
};

const intList = (name: string, value: unknown): number[] | undefined => {
  const values = list(
    typeof value === 'string' ? value.split(',') : value,
  )?.map(Number);
  if (values?.some((n) => !Number.isInteger(n))) {
    throw new BadRequestException(`${name} must be integers`);
  }
  return values;
};

const isTrue = (value: unknown) =>
  value === true || value === 'true' || value === '1';

const date = (name: string, value: unknown, endOfDay = false) => {
  if (value === undefined || value === '') return undefined;
  const text = String(value);
  // A plain day (YYYY-MM-DD) covers the whole day.
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? new Date(`${text}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`)
    : new Date(text);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`${name} is not a date`);
  }
  return parsed;
};

export function parseSearchQuery(
  query: Record<string, any>,
): AnnotationSearchDto {
  const dto: AnnotationSearchDto = {
    page: 0,
    pageSize: 50,
  };
  dto.projectIds = intList('projectId', query.projectId);
  if (query.status) {
    if (!Object.values(AnnotationStatus).includes(query.status)) {
      throw new BadRequestException(`Unknown status ${query.status}`);
    }
    dto.status = query.status;
  }
  if (query.origin) {
    if (!Object.values(AnnotationOrigin).includes(query.origin)) {
      throw new BadRequestException(`Unknown origin ${query.origin}`);
    }
    dto.origin = query.origin;
  }
  dto.batchIds = intList('batchId', query.batchId);
  dto.models = list(query.model);
  dto.creators = list(query.creator);
  dto.tags = list(query.tag);
  dto.canvases = list(query.canvas);
  if (typeof query.q === 'string' && query.q.trim()) {
    dto.q = query.q.trim().slice(0, 200);
  }
  dto.uncertain = isTrue(query.uncertain);
  dto.hasSources = isTrue(query.hasSources);
  const confidence = list(
    typeof query.confidence === 'string'
      ? query.confidence.split(',')
      : query.confidence,
  );
  if (
    confidence?.some(
      (c) => !(CONFIDENCE_FILTERS as readonly string[]).includes(c),
    )
  ) {
    throw new BadRequestException(
      `confidence must be one of ${CONFIDENCE_FILTERS.join(', ')}`,
    );
  }
  dto.confidence = confidence as ConfidenceFilter[] | undefined;
  dto.editedByHuman = isTrue(query.editedByHuman);
  dto.dateFrom = date('dateFrom', query.dateFrom);
  dto.dateTo = date('dateTo', query.dateTo, true);
  if (query.sort !== undefined) {
    if (!SEARCH_SORTS.includes(query.sort)) {
      throw new BadRequestException(`Unknown sort ${query.sort}`);
    }
    dto.sort = query.sort;
  }
  if (query.order !== undefined) {
    if (query.order !== 'asc' && query.order !== 'desc') {
      throw new BadRequestException('order must be asc or desc');
    }
    dto.order = query.order;
  }
  if (query.page !== undefined) {
    dto.page = Number(query.page);
    if (!Number.isInteger(dto.page) || dto.page < 0) {
      throw new BadRequestException('page must be a positive integer');
    }
  }
  if (query.pageSize !== undefined) {
    dto.pageSize = Number(query.pageSize);
    if (
      !Number.isInteger(dto.pageSize) ||
      dto.pageSize < 1 ||
      dto.pageSize > MAX_PAGE_SIZE
    ) {
      throw new BadRequestException(
        `pageSize must be between 1 and ${MAX_PAGE_SIZE}`,
      );
    }
  }
  return dto;
}
