import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiTokenScope } from '../api-token.constants';

export class CreateApiTokenDto {
  @ApiProperty({ description: 'What the token is for', maxLength: 100 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiProperty({ enum: ApiTokenScope })
  @IsEnum(ApiTokenScope)
  scope!: ApiTokenScope;

  @ApiPropertyOptional({
    description: 'Days before the token expires; absent or null: never',
    minimum: 1,
    maximum: 3650,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  expiresInDays?: number | null;
}
