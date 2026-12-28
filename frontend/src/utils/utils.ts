import { Settings } from '../features/admin/types/type.ts';

/**
 * Extensions a media upload may have. The backend enforces the same list
 * (MEDIA_MIME_TYPES_BY_EXTENSION in
 * backend/src/BaseEntities/media/utils/fileFilterMedia.ts): keep them in sync.
 * SVG is not allowed (it can carry scripts); audio and video are added as links.
 */
export const MEDIA_UPLOAD_EXTENSIONS = [
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'tif', 'tiff',
  'txt', 'md', 'csv', 'json', 'xml', 'html', 'htm', 'xhtml',
  'pdf', 'rtf', 'odt', 'ods', 'odp', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
];

export const isValidFileForUpload = (file: File) => {
  if (isVideoOrAudioFile(file)) return false;
  const dot = file.name.lastIndexOf('.');
  if (dot < 0) return false;
  const extension = file.name.slice(dot + 1).toLowerCase();
  return MEDIA_UPLOAD_EXTENSIONS.includes(extension);
};

export function isDataUrl(url: string | undefined): boolean {
  return typeof url === 'string' && url.trim().startsWith('data:');
}

const isVideoOrAudioFile = (file: File) => {
  return file.type.startsWith('video/') || file.type.startsWith('audio/');
};

export const isFileSizeOverLimit = (file: File, MAX_UPLOAD_SIZE: number) => {
  const fileSizeMo = file.size / (1024 * 1024);
  return fileSizeMo >= MAX_UPLOAD_SIZE;
};

export const MENU_ELEMENT = {
  PROJECTS: 'PROJECT',
  GROUPS: 'GROUPS',
  MEDIA: 'MEDIA',
  MANIFEST: 'MANIFEST',
  SETTING: 'SETTING',
  ADMIN: 'ADMIN',
  ANNOTATION: 'ANNOTATION',
};

export const getSettingValue = (
  key: SettingKeys,
  settings: Settings | undefined,
) => {
  if (!settings) return undefined;

  return (
    settings.mutableSettings.find((s) => s.key === key)?.value ??
    settings.unMutableSettings.find(([k]) => k === key)?.[1]
  );
};

export enum SettingKeys {
  ALLOW_NEW_USER = 'ALLOW_NEW_USER',
  ALLOW_PEERTUBE_MEDIA = 'ALLOW_PEERTUBE_MEDIA',
  ALLOW_PUBLISH = 'ALLOW_PUBLISH',
  ALLOW_YOUTUBE_MEDIA = 'ALLOW_YOUTUBE_MEDIA',
  API_URL = 'API_URL',
  BACKEND_LOG_LVL = 'BACKEND_LOG_LVL',
  CADDY_URL = 'CADDY_URL',
  IIIF_IMAGE_AUTH = 'IIIF_IMAGE_AUTH',
  IIIF_IMAGE_SERVER = 'IIIF_IMAGE_SERVER',
  CLASSIC_AUTHENTICATION = 'CLASSIC_AUTHENTICATION',
  DB_SIZE = 'DB_SIZE',
  DISABLE_PROJECT_LOCK = 'DISABLE_PROJECT_LOCK',
  EXPLORE_ENABLED = 'EXPLORE_ENABLED',
  INSTANCE_NAME = 'INSTANCE_NAME',
  LAST_MIGRATION = 'LAST_MIGRATION',
  LAST_MIGRATION_NAME = 'LAST_MIGRATION_NAME',
  LAST_STARTING_TIME = 'LAST_STARTING_TIME',
  MAX_UPLOAD_SIZE = 'MAX_UPLOAD_SIZE',
  OPENID_CONNECTION = 'OPENID_CONNECTION',
  PASSWORD_MIN_LENGTH = 'PASSWORD_MIN_LENGTH',
  PENDING_MIGRATIONS = 'PENDING_MIGRATIONS',
  SWAGGER_URL = 'SWAGGER_URL',
  UPLOAD_FOLDER_SIZE = 'UPLOAD_FOLDER_SIZE',
}

/**
 * Backend endpoint that starts an OpenID Connect login (PKCE, state and nonce
 * kept in an httpOnly cookie) and redirects to the identity provider.
 */
export const OIDC_LOGIN_URL = `${import.meta.env.VITE_BACKEND_URL}/auth/oidc/login`;

export function startOidcLogin() {
  window.location.assign(OIDC_LOGIN_URL);
}

export function isValidUrl(string: string) {
  try {
    const url = new URL(string);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
