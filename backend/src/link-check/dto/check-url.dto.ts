import { IsString, MaxLength } from 'class-validator';

export class CheckUrlDto {
  @IsString()
  @MaxLength(2048)
  url!: string;
}
