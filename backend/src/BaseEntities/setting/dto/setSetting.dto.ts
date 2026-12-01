import { Allow, IsString } from 'class-validator';

export class SetSettingDto {
  @IsString()
  key: string;

  @Allow()
  value: string;
}
