import { Allow, IsOptional } from 'class-validator';
import { UserGroup } from '../../../BaseEntities/user-group/entities/user-group.entity';

/** Body of POST /link-media-group/media/link. */
export class LinkMediaDto {
  @Allow()
  url: string;

  @Allow()
  idCreator: number;

  /** Only its id and title are read. */
  @Allow()
  user_group: UserGroup;
}

/** Multipart fields of POST /link-media-group/media/upload (all strings). */
export class UploadMediaDto {
  @Allow()
  idCreator: string;

  /** JSON of the user group. */
  @Allow()
  user_group: string;

  @IsOptional()
  description?: string;

  /** JSON array of tags (e.g. the name of the uploaded folder). */
  @IsOptional()
  tags?: string;
}
