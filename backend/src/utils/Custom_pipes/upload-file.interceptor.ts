import {
  CallHandler,
  ExecutionContext,
  Inject,
  mixin,
  NestInterceptor,
  Type,
} from '@nestjs/common';
import * as fs from 'fs';
import multer from 'multer';
import { transformException } from '@nestjs/platform-express/multer/multer/multer.utils';
import { Observable } from 'rxjs';
import { SettingsService } from '../../BaseEntities/setting/setting.service';
import { SettingKeys } from '../../BaseEntities/setting/utils.setting';
import { PlansService } from '../../plans/plans.service';
import { UPLOAD_FOLDER } from '../constants';
import { removeUploadedFile } from '../removeUploadedFile';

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
 * of writing it to disk first. The user's plan may set a lower limit, and a
 * storage limit. Needs the AuthGuard on the route.
 */
export function UploadFileInterceptor(
  fieldName: string,
  options: Omit<multer.Options, 'limits'>,
): Type<NestInterceptor> {
  class MixinInterceptor implements NestInterceptor {
    constructor(
      @Inject(SettingsService)
      private readonly settingsService: SettingsService,
      @Inject(PlansService)
      private readonly plans: PlansService,
    ) {}

    async intercept(
      context: ExecutionContext,
      next: CallHandler,
    ): Promise<Observable<unknown>> {
      const ctx = context.switchToHttp();
      const req = ctx.getRequest();
      const userId = Number(req.user.sub);
      const max = await this.plans.uploadLimit(
        userId,
        await getMaxUploadSizeBytes(this.settingsService),
      );
      const upload = multer({
        ...options,
        // Multer (2.5+) refuses a file over `fileSize` and keeps one of
        // exactly MAX_UPLOAD_SIZE, as before.
        limits: { fileSize: max.bytes, files: 1 },
      }).single(fieldName);

      await new Promise<void>((resolve, reject) =>
        upload(req, ctx.getResponse(), (err: unknown) => {
          if (!err) return resolve();
          removeEmptyUploadFolder(req.generatedHash);
          const tooLarge = (err as any).code === 'LIMIT_FILE_SIZE';
          reject(
            tooLarge && max.error
              ? max.error
              : transformException(err as Error),
          );
        }),
      );
      // The storage of the plan: the file is on disk, not in the database yet.
      if (req.file) {
        try {
          await this.plans.assertCanStore(userId, req.file.size);
        } catch (error) {
          await removeUploadedFile(req.file.path);
          removeEmptyUploadFolder(req.generatedHash);
          throw error;
        }
      }
      return next.handle();
    }
  }
  return mixin(MixinInterceptor);
}
