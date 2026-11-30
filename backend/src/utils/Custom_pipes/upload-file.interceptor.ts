import {
  CallHandler,
  ExecutionContext,
  Inject,
  mixin,
  NestInterceptor,
  Type,
} from '@nestjs/common';
import * as fs from 'fs';
import * as multer from 'multer';
import { transformException } from '@nestjs/platform-express/multer/multer/multer.utils';
import { Observable } from 'rxjs';
import { SettingsService } from '../../BaseEntities/setting/setting.service';
import { SettingKeys } from '../../BaseEntities/setting/utils.setting';
import { UPLOAD_FOLDER } from '../constants';

/** Default MAX_UPLOAD_SIZE, in MB, when neither the setting nor the env var is set. */
const DEFAULT_MAX_UPLOAD_SIZE_MB = 1000;

/**
 * Maximum size of an uploaded file, in bytes. Read on each request so that
 * a change of the MAX_UPLOAD_SIZE setting (in MB) applies at once.
 */
export async function getMaxUploadSizeBytes(
  settingsService: SettingsService,
): Promise<number> {
  const raw =
    (await settingsService.get(SettingKeys.MAX_UPLOAD_SIZE)) ??
    process.env.MAX_UPLOAD_SIZE;
  const mb = parseInt(raw ?? '', 10);
  return (
    (Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_UPLOAD_SIZE_MB) *
    1024 *
    1024
  );
}

/** Remove the per-upload folder a refused upload left behind, if empty. */
function removeEmptyUploadFolder(hash: string | undefined) {
  if (!hash) return;
  try {
    fs.rmdirSync(`${UPLOAD_FOLDER}/${hash}`);
  } catch {
    // Not empty (a re-upload into an existing folder) or already gone.
  }
}

/**
 * Like Nest's FileInterceptor(fieldName, options), but with
 * `limits.fileSize` taken from the MAX_UPLOAD_SIZE setting at request time:
 * multer stops reading a file as soon as it is over the limit (413) instead
 * of writing it to disk first.
 */
export function UploadFileInterceptor(
  fieldName: string,
  options: Omit<multer.Options, 'limits'>,
): Type<NestInterceptor> {
  class MixinInterceptor implements NestInterceptor {
    constructor(
      @Inject(SettingsService)
      private readonly settingsService: SettingsService,
    ) {}

    async intercept(
      context: ExecutionContext,
      next: CallHandler,
    ): Promise<Observable<unknown>> {
      const ctx = context.switchToHttp();
      const req = ctx.getRequest();
      const maxBytes = await getMaxUploadSizeBytes(this.settingsService);
      const upload = multer({
        ...options,
        // busboy flags a file that reaches `fileSize`: + 1 keeps a file of
        // exactly MAX_UPLOAD_SIZE allowed, as before.
        limits: { fileSize: maxBytes + 1, files: 1 },
      }).single(fieldName);

      await new Promise<void>((resolve, reject) =>
        upload(req, ctx.getResponse(), (err: unknown) => {
          if (!err) return resolve();
          removeEmptyUploadFolder(req.generatedHash);
          reject(transformException(err as Error));
        }),
      );
      return next.handle();
    }
  }
  return mixin(MixinInterceptor);
}
