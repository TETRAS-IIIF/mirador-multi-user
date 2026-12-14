import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import sharp from 'sharp';
import { Observable } from 'rxjs';
import * as fs from 'fs';
import * as path from 'path';
import { THUMBNAIL_FILE_NAME, uploadDir } from '../upload-urls';
import { isImage } from '../checkTypes/isImage';
import { mediaTypes } from '../../enum/mediaTypes';
import { isHtmlFile, postTreatmentOfHtmlFile } from './htmlFileTreatment';
import { imageProcessingException, readImage } from '../image-input';
import { CustomLogger } from '../Logger/CustomLogger.service';
import { inUploadFolder } from '../upload-folder';

/**
 * After an upload or a re-upload: writes the thumbnail of an image next to
 * it, and post-treats HTML files. An image sharp cannot process (over the
 * MEDIA_MAX_INPUT_PIXELS limit, or unreadable) is refused with a 422 and
 * removed, so no file or folder is left behind.
 */
@Injectable()
export class SharpPipeInterceptor implements NestInterceptor {
  private readonly logger = new CustomLogger();

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest();
    const file: Express.Multer.File | undefined = request.file;

    if (file && isImage(file)) {
      request.fileType = mediaTypes.IMAGE;
      try {
        const buffer = await readImage(file.path)
          .resize(200, 200)
          .webp({ effort: 3 })
          .toBuffer();
        await sharp(buffer).toFile(
          `${file.destination}/${THUMBNAIL_FILE_NAME}`,
        );
      } catch (error) {
        const exception = await imageProcessingException(error, file.path);
        this.logger.warn(
          `Image upload refused (${file.originalname}): ${(error as Error)?.message}`,
        );
        await discardUpload(request, file);
        throw exception;
      }
      return next.handle();
    }

    request.fileType = mediaTypes.OTHER;
    if (file && isHtmlFile(file)) {
      // Multer builds the path from the client's file name: stay inside
      // the upload folder.
      const filepath = inUploadFolder(file.path);
      const htmlContent = fs.readFileSync(filepath, 'utf-8');
      const updatedContent = postTreatmentOfHtmlFile(htmlContent);

      fs.writeFileSync(filepath, updatedContent, 'utf-8');
    }
    return next.handle();
  }
}

/**
 * Removes a refused upload: the new media's own folder for a first upload,
 * only the temporary file for a re-upload (the media's folder and its
 * current file stay).
 */
async function discardUpload(request: any, file: Express.Multer.File) {
  const hash: string | undefined = request.generatedHash;
  const ownFolder =
    !request.reuploadTarget &&
    typeof hash === 'string' &&
    hash !== '' &&
    path.resolve(file.destination) === path.resolve(uploadDir(hash));
  try {
    // Never remove anything outside the upload folder (the file path comes
    // from the client's file name).
    if (ownFolder) {
      const folder = inUploadFolder(file.destination);
      await fs.promises.rm(folder, { recursive: true, force: true });
    } else {
      const filePath = inUploadFolder(file.path);
      await fs.promises.rm(filePath, { force: true });
    }
  } catch {
    // Already gone, or outside the upload folder: leave it.
  }
}
