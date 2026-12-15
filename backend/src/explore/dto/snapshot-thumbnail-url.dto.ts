import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

/** One of the image URLs offered by `GET .../card` (`thumbnailCandidates`). */
export class SnapshotThumbnailUrlDto {
  @ApiProperty()
  @IsString()
  @MaxLength(4096)
  url: string;
}
