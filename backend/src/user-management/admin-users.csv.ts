import { UserWithContentCounts } from '../BaseEntities/users/users.service';

/** Most rows one export returns. */
export const MAX_EXPORT_ROWS = 100_000;

const COLUMNS: [string, (user: UserWithContentCounts) => unknown][] = [
  ['id', (u) => u.id],
  ['mail', (u) => u.mail],
  ['name', (u) => u.name],
  ['admin', (u) => Boolean(u._isAdmin)],
  ['email_confirmed', (u) => Boolean(u.isEmailConfirmed)],
  ['terms_validated_at', (u) => u.termsValidatedAt],
  ['created_at', (u) => u.createdAt],
  ['last_connected_at', (u) => u.lastConnectedAt],
  ['login_count', (u) => u.loginCounter],
  ['projects', (u) => u.projectCount],
  ['manifests', (u) => u.manifestCount],
  ['media', (u) => u.mediaCount],
  ['preferred_language', (u) => u.preferredLanguage],
];

/**
 * One CSV field. A text a spreadsheet would run as a formula (`=`, `+`, `-`,
 * `@`, tab, carriage return first) gets a leading quote; every field is
 * quoted.
 */
export const csvField = (value: unknown): string => {
  let text =
    value === null || value === undefined
      ? ''
      : value instanceof Date
        ? value.toISOString()
        : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
};

/** The users as CSV (RFC 4180, CRLF line ends, header row first). */
export const adminUsersCsv = (users: UserWithContentCounts[]): string =>
  [
    COLUMNS.map(([name]) => name).join(','),
    ...users.map((user) =>
      COLUMNS.map(([, valueOf]) => csvField(valueOf(user))).join(','),
    ),
  ].join('\r\n') + '\r\n';
