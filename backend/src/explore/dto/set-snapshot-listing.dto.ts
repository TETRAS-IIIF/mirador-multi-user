import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

/** The owner's choice: listed in Explore, or link only. */
export class SetSnapshotListingDto {
  @ApiProperty()
  @IsBoolean()
  listed: boolean;

  /** "I have the right to publish this": needed once, before listing. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  termsAccepted?: boolean;
}
