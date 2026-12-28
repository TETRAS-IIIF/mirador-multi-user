import * as process from 'node:process';
import { passwordMinLength } from '../../auth/password-policy';
import { imageServerBaseUrl } from '../../utils/upload-urls';

export const requiredSettings = {
  ALLOW_NEW_USER: process.env.ALLOW_CREATE_USER
    ? process.env.ALLOW_CREATE_USER
    : 'true',
  ALLOW_PEERTUBE_MEDIA: process.env.ALLOW_PEERTUBE_MEDIA,
  ALLOW_YOUTUBE_MEDIA: process.env.ALLOW_YOUTUBE_MEDIA,
  BUSINESS_ALERT_ACTIVATED: 'false',
  CLASSIC_AUTHENTICATION: process.env.CLASSIC_AUTHENTICATION
    ? process.env.CLASSIC_AUTHENTICATION
    : 'true',
  DELETE_OIDC_ACCOUNT_ON_ACCOUNT_DELETE: 'false',
  MAX_UPLOAD_SIZE: process.env.MAX_UPLOAD_SIZE,
  OPENID_CONNECTION: process.env.OPENID_CONNECTION,
  TEST_FEATURES: 'false',
  DISABLE_PROJECT_LOCK: 'false',
  // Publishing projects as snapshots; Explore needs it (see PublishPolicyService).
  ALLOW_PUBLISH: process.env.ALLOW_PUBLISH ? process.env.ALLOW_PUBLISH : 'true',
  EXPLORE_ENABLED: process.env.EXPLORE_ENABLED
    ? process.env.EXPLORE_ENABLED
    : 'false',
};

/** "on" when the image server checks image tokens, else "off". */
export function imageAuthSetting(): 'on' | 'off' {
  return (process.env.IIIF_IMAGE_AUTH ?? '').trim().toLowerCase() === 'on'
    ? 'on'
    : 'off';
}

export const unMutableSettings = new Map<string, string | undefined>([
  ['API_URL', process.env.BACKEND_URL],
  ['CADDY_URL', process.env.CADDY_URL],
  // IIIF Image server (Cantaloupe): its URL, empty when images are served by
  // Caddy only. The backend gets it only from the cantaloupe.yml layer.
  ['IIIF_IMAGE_SERVER', imageServerBaseUrl()],
  // Access control of the image server: "on" or "off" (cantaloupe.yml).
  ['IIIF_IMAGE_AUTH', imageAuthSetting()],
  [
    'SWAGGER_URL',
    `${process.env.BACKEND_URL}/${process.env.SWAGGER_RELATIVE_PATH}`,
  ],
  ['BACKEND_LOG_LVL', process.env.LOG_LEVEL],
  ['INSTANCE_NAME', process.env.INSTANCE_NAME],
  ['ADMIN_MAIL', process.env.ADMIN_MAIL],
  // Read by the sign-up, profile and reset-password forms.
  ['PASSWORD_MIN_LENGTH', String(passwordMinLength())],
]);

/**
 * Settings the frontend needs before or without admin rights (login page,
 * upload size, project lock). `GET /settings` returns only these; everything
 * else (sizes, dates, log level, URLs) is for admins (`GET /settings/admin`).
 */
export const publicMutableSettingKeys: readonly string[] = [
  'ALLOW_NEW_USER',
  'ALLOW_PUBLISH',
  'CLASSIC_AUTHENTICATION',
  'DISABLE_PROJECT_LOCK',
  'EXPLORE_ENABLED',
  'MAX_UPLOAD_SIZE',
  'OPENID_CONNECTION',
];
export const publicUnMutableSettingKeys: readonly string[] = ['INSTANCE_NAME'];

export enum SettingKeys {
  ALLOW_NEW_USER = 'ALLOW_NEW_USER',
  ALLOW_PEERTUBE_MEDIA = 'ALLOW_PEERTUBE_MEDIA',
  ALLOW_PUBLISH = 'ALLOW_PUBLISH',
  ALLOW_YOUTUBE_MEDIA = 'ALLOW_YOUTUBE_MEDIA',
  API_URL = 'API_URL',
  BACKEND_LOG_LVL = 'BACKEND_LOG_LVL',
  BUSINESS_ALERT_ACTIVATED = 'BUSINESS_ALERT_ACTIVATED',
  CADDY_URL = 'CADDY_URL',
  CLASSIC_AUTHENTICATION = 'CLASSIC_AUTHENTICATION',
  IIIF_IMAGE_AUTH = 'IIIF_IMAGE_AUTH',
  IIIF_IMAGE_SERVER = 'IIIF_IMAGE_SERVER',
  DELETE_OIDC_ACCOUNT_ON_ACCOUNT_DELETE = 'DELETE_OIDC_ACCOUNT_ON_ACCOUNT_DELETE',
  INSTANCE_NAME = 'INSTANCE_NAME',
  MAX_UPLOAD_SIZE = 'MAX_UPLOAD_SIZE',
  OPENID_CONNECTION = 'OPENID_CONNECTION',
  PASSWORD_MIN_LENGTH = 'PASSWORD_MIN_LENGTH',
  SWAGGER_URL = 'SWAGGER_URL',
  TEST_FEATURES = 'TEST_FEATURES',
  DISABLE_PROJECT_LOCK = 'DISABLE_PROJECT_LOCK',
  EXPLORE_ENABLED = 'EXPLORE_ENABLED',
}

export const parseHumanSizeToMB = (humanSize: string): number => {
  const size = parseFloat(humanSize);
  const unit = humanSize.replace(/[0-9.]/g, '').toUpperCase();

  switch (unit) {
    case 'K':
      return size / 1024;
    case 'M':
      return size;
    case 'G':
      return size * 1024;
    case 'T':
      return size * 1024 * 1024;
    default:
      return size;
  }
};
