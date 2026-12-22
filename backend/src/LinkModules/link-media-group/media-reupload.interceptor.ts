import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Injectable,
  NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import multer from 'multer';
import { Observable, catchError, throwError } from 'rxjs';
import { LinkMediaGroupService } from './link-media-group.service';
import { PlansService } from '../../plans/plans.service';
import { SettingsService } from '../../BaseEntities/setting/setting.service';
import { SettingKeys } from '../../BaseEntities/setting/utils.setting';
import { MediaGroupRights } from '../../enum/rights';
import { mediaOrigin } from '../../enum/origins';
import { UPLOAD_FOLDER } from '../../utils/constants';
import { fileFilterMedia } from '../../BaseEntities/media/utils/fileFilterMedia';

export interface ReuploadTarget {
  /** Absolute path of the media's hash folder, inside UPLOAD_FOLDER. */
  dir: string;
  /** Absolute path of the file to replace, inside `dir`. */
  file: string;
}

/**
 * Resolves where an uploaded media lives on disk from its database row, and
 * refuses any hash or file name that would leave its own folder inside
 * UPLOAD_FOLDER.
 */
export function resolveReuploadTarget(
  hash: string | null | undefined,
  fileName: string | null | undefined,
  uploadFolder = UPLOAD_FOLDER,
): ReuploadTarget {
  if (!hash || !fileName) {
    throw new BadRequestException('This media has no uploaded file');
  }
  const root = path.resolve(uploadFolder);
  const dir = path.resolve(root, hash);
  const file = path.resolve(dir, fileName);
  if (
    path.dirname(dir) !== root ||
    path.dirname(file) !== dir ||
    path.basename(file) !== fileName
  ) {
    throw new BadRequestException('Invalid media path');
  }
  return { dir, file };
}

/**
 * Multipart handling for `POST /link-media-group/media/reupload`.
 *
 * The media is identified by the `mediaId` form field, which must come before
 * the `file` field. Before multer writes anything, the caller's rights on the
 * media are checked (admin or editor through one of their groups) and the
 * destination is taken from the media row. The upload goes to a temporary
 * name in the media's folder; the handler renames it over the existing file,
 * so the file keeps its URL. A refused request writes nothing.
 */
@Injectable()
export class MediaReuploadInterceptor implements NestInterceptor {
  constructor(
    private readonly linkMediaGroupService: LinkMediaGroupService,
    private readonly settingService: SettingsService,
    private readonly plans: PlansService,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const http = context.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();

    const maxUploadSize =
      parseInt(
        (await this.settingService.get(SettingKeys.MAX_UPLOAD_SIZE)) ??
          process.env.MAX_UPLOAD_SIZE ??
          '1000',
        10,
      ) *
      1024 *
      1024;

    const max = await this.plans.uploadLimit(req.user.sub, maxUploadSize);

    const upload = multer({
      storage: multer.diskStorage({
        destination: (request: any, _file, callback) => {
          this.authorize(request)
            .then((target) => {
              fs.mkdirSync(target.dir, { recursive: true });
              request.reuploadTarget = target;
              callback(null, target.dir);
            })
            .catch((error) => callback(error, ''));
        },
        filename: (_request, _file, callback) => {
          callback(null, `.reupload-${randomUUID()}`);
        },
      }),
      fileFilter: fileFilterMedia,
      limits: { fileSize: max.bytes, files: 1 },
    }).single('file');

    await new Promise<void>((resolve, reject) =>
      upload(req, res, (error: any) => (error ? reject(error) : resolve())),
    ).catch((error) => {
      removeQuietly(req.file?.path);
      if (error?.code === 'LIMIT_FILE_SIZE' && max.error) throw max.error;
      throw toHttpException(error);
    });

    if (!req.file || !req.reuploadTarget) {
      throw new BadRequestException('Missing file');
    }
    try {
      const old = await fs.promises
        .stat(req.reuploadTarget.file)
        .catch(() => null);
      await this.plans.assertCanReplaceFile(
        Number(req.body.mediaId),
        old?.size ?? 0,
        req.file.size,
      );
    } catch (error) {
      removeQuietly(req.file.path);
      throw error;
    }

    return next.handle().pipe(
      catchError((error) => {
        removeQuietly(req.file?.path);
        return throwError(() => error);
      }),
    );
  }

  private async authorize(req: any): Promise<ReuploadTarget> {
    const rawId = req.body?.mediaId;
    if (typeof rawId !== 'string' || !/^\d+$/.test(rawId)) {
      throw new BadRequestException(
        'mediaId is required and must be sent before the file',
      );
    }
    const link = await this.linkMediaGroupService.getHighestRightForMedia(
      req.user.sub,
      Number(rawId),
    );
    if (
      !link ||
      ![MediaGroupRights.ADMIN, MediaGroupRights.EDITOR].includes(link.rights)
    ) {
      throw new ForbiddenException(
        'User does not have access to this media or the media does not exist',
      );
    }
    const media = link.media;
    if (!media || media.origin !== mediaOrigin.UPLOAD) {
      throw new BadRequestException('This media has no uploaded file');
    }
    return resolveReuploadTarget(media.hash, media.path);
  }
}

function removeQuietly(filePath?: string) {
  if (!filePath) return;
  fs.promises.unlink(filePath).catch(() => undefined);
}

function toHttpException(error: any): Error {
  if (error instanceof HttpException) return error;
  if (error?.code === 'LIMIT_FILE_SIZE') {
    // Same status as the first upload (UploadFileInterceptor).
    return new PayloadTooLargeException(
      'File size exceeds the maximum allowed.',
    );
  }
  if (error instanceof multer.MulterError) {
    return new BadRequestException(error.message);
  }
  return error;
}
