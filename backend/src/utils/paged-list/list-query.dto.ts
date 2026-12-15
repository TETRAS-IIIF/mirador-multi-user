import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export const LIST_SORT_FIELDS = ['updated_at', 'created_at', 'title'] as const;
export type ListSortField = (typeof LIST_SORT_FIELDS)[number];
export const LIST_OWNER_FILTERS = ['all', 'mine', 'shared'] as const;
export type ListOwnerFilter = (typeof LIST_OWNER_FILTERS)[number];
export const LIST_MAX_PAGE_SIZE = 100;

const POSITIVE_INT = /^[1-9]\d{0,5}$/;

/**
 * Query string of the project, manifest and media lists.
 *
 * Every field is optional. Without `page` and `size` the route keeps its old
 * answer (the whole array), so existing callers are unaffected; with one of
 * them it answers a page: `{ items, total, page, size, tags }`.
 *
 * The global ValidationPipe runs with `transform` off: values reach the
 * handler as strings and `parseListQuery` turns them into numbers and lists.
 * Each check also refuses arrays (`?q=a&q=b`).
 */
export class ListQueryDto {
  @ApiPropertyOptional({ description: 'Page number, from 1' })
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_INT)
  page?: string;

  @ApiPropertyOptional({
    description: `Items per page, 1 to ${LIST_MAX_PAGE_SIZE}`,
  })
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_INT)
  size?: string;

  @ApiPropertyOptional({
    description:
      'Search in title, description and tags (case and accent insensitive)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  q?: string;

  @ApiPropertyOptional({ enum: LIST_SORT_FIELDS })
  @IsOptional()
  @IsIn(LIST_SORT_FIELDS)
  sort?: ListSortField;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  dir?: 'asc' | 'desc';

  @ApiPropertyOptional({
    enum: LIST_OWNER_FILTERS,
    description: 'mine: items the user created; shared: items shared with them',
  })
  @IsOptional()
  @IsIn(LIST_OWNER_FILTERS)
  owner?: ListOwnerFilter;

  @ApiPropertyOptional({
    description: 'Comma-separated tags; an item must carry all of them',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  tags?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated media types (medias only)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  type?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated origins: upload, link, create',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  origin?: string;

  @ApiPropertyOptional({ description: 'ISO date: updated on or after' })
  @IsOptional()
  @IsDateString()
  updatedFrom?: string;

  @ApiPropertyOptional({ description: 'ISO date: updated on or before' })
  @IsOptional()
  @IsDateString()
  updatedTo?: string;
}
