import { IsBoolean } from 'class-validator';

export class LinkCheckPreferencesDto {
  @IsBoolean()
  linkCheckMails!: boolean;
}
