import { UnsupportedMediaTypeException } from '@nestjs/common';
import * as path from 'path';

/*
 * Files a user may upload as a media, by extension, with the MIME types a
 * browser sends for them. Uploads are served as-is by Caddy, which picks the
 * Content-Type from the extension: the extension decides how a browser will
 * render the file, so it is checked first, then the declared MIME type must
 * agree with it (or be a generic type a browser sends for unknown files).
 *
 * SVG is refused: it is an image that can carry scripts.
 * Audio and video are refused: they are added as links, not uploads.
 *
 * Keep in sync with MEDIA_UPLOAD_EXTENSIONS in frontend/src/utils/utils.ts.
 */
const TEXT = ['text/plain'];
const MEDIA_MIME_TYPES_BY_EXTENSION: Record<string, string[]> = {
  // Images (thumbnails made by sharp)
  '.jpg': ['image/jpeg', 'image/pjpeg'],
  '.jpeg': ['image/jpeg', 'image/pjpeg'],
  '.png': ['image/png'],
  '.gif': ['image/gif'],
  '.webp': ['image/webp'],
  '.avif': ['image/avif'],
  '.tif': ['image/tiff'],
  '.tiff': ['image/tiff'],
  // Text files, editable in MMU. The editor re-uploads them as text/plain.
  '.txt': TEXT,
  '.md': ['text/markdown', 'text/x-markdown', ...TEXT],
  '.csv': ['text/csv', 'application/vnd.ms-excel', ...TEXT],
  '.json': ['application/json', 'application/ld+json', ...TEXT],
  '.xml': ['application/xml', 'text/xml', ...TEXT],
  '.html': ['text/html', ...TEXT],
  '.htm': ['text/html', ...TEXT],
  '.xhtml': ['application/xhtml+xml', 'text/html', ...TEXT],
  // Documents
  '.pdf': ['application/pdf'],
  '.rtf': ['application/rtf', 'text/rtf'],
  '.odt': ['application/vnd.oasis.opendocument.text'],
  '.ods': ['application/vnd.oasis.opendocument.spreadsheet'],
  '.odp': ['application/vnd.oasis.opendocument.presentation'],
  '.doc': ['application/msword'],
  '.docx': [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  '.xls': ['application/vnd.ms-excel'],
  '.xlsx': [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  '.ppt': ['application/vnd.ms-powerpoint'],
  '.pptx': [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
};

/** What browsers send when they don't know the type of a file. */
const GENERIC_MIME_TYPES = ['', 'application/octet-stream'];

export const MEDIA_UPLOAD_EXTENSIONS = Object.keys(
  MEDIA_MIME_TYPES_BY_EXTENSION,
);

/** Whether a file with this name and declared MIME type may be uploaded. */
export function isAllowedMediaFile(
  fileName: string | undefined,
  mimeType: string | undefined,
): boolean {
  const extension = path.extname(fileName ?? '').toLowerCase();
  const allowedMimeTypes = MEDIA_MIME_TYPES_BY_EXTENSION[extension];
  if (!allowedMimeTypes) return false;
  // Drop parameters such as "; charset=utf-8".
  const mime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  return GENERIC_MIME_TYPES.includes(mime) || allowedMimeTypes.includes(mime);
}

export const fileFilterMedia = (req, file, callback) => {
  if (!isAllowedMediaFile(file.originalname, file.mimetype)) {
    return callback(
      new UnsupportedMediaTypeException('This file type is not allowed.'),
      false,
    );
  }
  callback(null, true);
};
