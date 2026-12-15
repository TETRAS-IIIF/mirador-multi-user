import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { CARD_LIMITS } from '../card-defaults';

/**
 * A snapshot's Explore card, as the owner edits it. Every field is
 * optional: only those sent change; `null` or '' clears one.
 */
export class UpdateSnapshotCardDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(CARD_LIMITS.title)
  title?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(CARD_LIMITS.description)
  description?: string | null;

  @ApiPropertyOptional({ type: [String], nullable: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CARD_LIMITS.tags)
  @IsString({ each: true })
  @MaxLength(CARD_LIMITS.tag, { each: true })
  tags?: string[] | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(CARD_LIMITS.period)
  period?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(CARD_LIMITS.institution)
  institution?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(CARD_LIMITS.authorName)
  authorName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(CARD_LIMITS.rights)
  rights?: string | null;
}
