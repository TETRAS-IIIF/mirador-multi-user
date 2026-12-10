import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Media } from '../BaseEntities/media/entities/media.entity';
import { Manifest } from '../BaseEntities/manifest/entities/manifest.entity';
import { imageTokenSecret, verifyImageToken } from './image-token';

/** Answer to "may this request to the image server be served?". */
export interface MediaAccessDecision {
  /** 200 allow, 401 no valid token, 404 not an MMU file. */
  status: 200 | 401 | 404;
  reason: string;
}

/**
 * `<hash>/<file>` from a Cantaloupe identifier, written with `/` (as the
 * delegate script receives it) or `~` (as in the URL). Null for anything
 * else: other separators, more than two segments, `.` or `..`.
 */
export function parseImageIdentifier(
  identifier: unknown,
): { hash: string; fileName: string } | null {
  // A query parameter can also arrive as an array (`?id=a&id=b`).
  if (typeof identifier !== 'string') return null;
  if (!identifier || identifier.length > 1024) return null;
  const parts = identifier.replace(/~/g, '/').split('/');
  if (parts.length !== 2) return null;
  const [hash, fileName] = parts;
  if (!hash || !fileName || /\\|\0/.test(identifier)) return null;
  if ([hash, fileName].some((p) => p === '.' || p === '..')) return null;
  return { hash, fileName };
}

@Injectable()
export class MediaAccessService {
  constructor(
    @InjectRepository(Media)
    private readonly mediaRepository: Repository<Media>,
    @InjectRepository(Manifest)
    private readonly manifestRepository: Repository<Manifest>,
  ) {}

  /**
   * Whether the image server may serve `identifier` to the holder of
   * `token`. Only called when IIIF_IMAGE_AUTH=on.
   */
  async decide(
    identifier: string | undefined,
    token: string | undefined,
  ): Promise<MediaAccessDecision> {
    const caller = verifyImageToken(token, imageTokenSecret());
    if (!caller) return { status: 401, reason: 'missing or invalid token' };

    const location = parseImageIdentifier(identifier);
    if (!location || !(await this.isMmuFile(location))) {
      return { status: 404, reason: 'not an MMU upload' };
    }

    // Every media and manifest is public today (shared links, external
    // viewers), so any logged-in user may see it. When media get a
    // "private" flag, check here that `caller.sub` belongs to a group the
    // media is shared with (LinkMediaGroup) before allowing it.
    return { status: 200, reason: 'public media' };
  }

  /**
   * True when the file is an uploaded media, or sits in the upload folder
   * of a media or a manifest (same hash).
   */
  private async isMmuFile({
    hash,
    fileName,
  }: {
    hash: string;
    fileName: string;
  }): Promise<boolean> {
    // A media in the trash keeps its file and stays served until purged.
    if (
      await this.mediaRepository.exists({
        where: { hash, path: fileName },
        withDeleted: true,
      })
    )
      return true;
    return (
      (await this.mediaRepository.exists({
        where: { hash },
        withDeleted: true,
      })) || (await this.manifestRepository.exists({ where: { hash } }))
    );
  }
}
