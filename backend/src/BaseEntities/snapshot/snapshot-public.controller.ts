import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  ServableSnapshot,
  SnapshotPublicService,
} from './snapshot-public.service';
import { Public } from '../../auth/public.decorator';

/**
 * Short, so that turning publishing off or taking a snapshot down applies
 * within a minute, even behind a cache.
 */
export const SNAPSHOT_CACHE_CONTROL = 'public, max-age=60';

/** Per client address and per route, see config/throttle.ts. */
const MINUTE = 60_000;
export const SNAPSHOT_THROTTLE = { limit: 120, ttl: MINUTE };
/** Higher: an Explore page shows many thumbnails at once. */
export const THUMBNAIL_THROTTLE = { limit: 600, ttl: MINUTE };

/**
 * Validator of a snapshot response: changes whenever the snapshot row does
 * (`updated_at`), so a client that has it gets a 304 without the backend
 * reading the content.
 */
export const snapshotEtag = (snapshot: ServableSnapshot, kind: string) =>
  `"${kind}-${snapshot.id}-${new Date(snapshot.updated_at).getTime()}"`;

/** True when the request's If-None-Match names this ETag (weak or strong). */
export function matchesEtag(header: unknown, etag: string): boolean {
  if (typeof header !== 'string') return false;
  return header
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === '*' || tag === etag);
}

/**
 * Public routes of published snapshots, no login. Anything that may not be
 * served answers 404, never 403.
 */
@Controller('snapshots')
export class SnapshotPublicController {
  constructor(private readonly snapshots: SnapshotPublicService) {}

  /**
   * Sends the validators and answers 304 when the client already has this
   * version. True when the response is finished.
   */
  private notModified(
    req: Request,
    res: Response,
    snapshot: ServableSnapshot,
    kind: string,
  ): boolean {
    const etag = snapshotEtag(snapshot, kind);
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', SNAPSHOT_CACHE_CONTROL);
    if (matchesEtag(req.headers['if-none-match'], etag)) {
      res.status(304).end();
      return true;
    }
    return false;
  }

  @ApiOperation({
    summary:
      'Workspace JSON of a published snapshot (public; 404 when publishing is off, the hash is unknown or the snapshot is taken down)',
  })
  @Throttle({ default: SNAPSHOT_THROTTLE })
  @Public()
  @Get(':hash')
  async workspace(
    @Param('hash') hash: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const snapshot = await this.snapshots.servableSnapshot(hash);
    if (this.notModified(req, res, snapshot, 'w')) return;
    const text = await this.snapshots.workspaceText(snapshot);
    res.status(200).type('application/json').send(text);
  }

  @ApiOperation({
    summary:
      'WebP thumbnail of a snapshot listed in Explore (public; 404 when Explore is off or the snapshot is not listed or moderated)',
  })
  @Throttle({ default: THUMBNAIL_THROTTLE })
  @Public()
  @Get(':hash/thumbnail')
  async thumbnail(
    @Param('hash') hash: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const snapshot = await this.snapshots.listedSnapshot(hash);
    if (this.notModified(req, res, snapshot, 't')) return;
    const image = await this.snapshots.thumbnail(snapshot);
    res.status(200).type('image/webp').send(image);
  }
}
