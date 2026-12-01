// tests/e2e/helpers/settings.ts
import { APIRequestContext, BrowserContext, Page } from '@playwright/test';

/**
 * Instance settings (`GET <backend>/settings`), as the frontend reads them.
 *
 * Tests about the UI mock them with `mockSettings`, so they don't depend on
 * how the stack under test is configured (OpenID on/off, registration
 * allowed...). Tests that check the real stack read them with
 * `getSettings` and adapt their expectations.
 */
export const BACKEND_URL = (
  process.env.VITE_BACKEND_URL || 'http://localhost:3000'
).replace(/\/+$/, '');

export type SettingsOverrides = Partial<Record<string, string>>;

const defaultMutableSettings: Record<string, string> = {
  ALLOW_NEW_USER: 'true',
  ALLOW_PEERTUBE_MEDIA: 'true',
  ALLOW_YOUTUBE_MEDIA: 'true',
  BUSINESS_ALERT_ACTIVATED: 'false',
  CLASSIC_AUTHENTICATION: 'true',
  DELETE_OIDC_ACCOUNT_ON_ACCOUNT_DELETE: 'false',
  MAX_UPLOAD_SIZE: '5',
  OPENID_CONNECTION: 'false',
  TEST_FEATURES: 'false',
  DISABLE_PROJECT_LOCK: 'false',
};

export function buildSettings(overrides: SettingsOverrides = {}) {
  const values = { ...defaultMutableSettings, ...overrides };
  return {
    mutableSettings: Object.entries(values).map(([key, value], i) => ({
      id: i + 1,
      key,
      value,
    })),
    unMutableSettings: [
      ['API_URL', BACKEND_URL],
      ['INSTANCE_NAME', 'Mirador Multi User'],
    ],
  };
}

/** Answers `GET <backend>/settings` with defaults plus `overrides`. */
export async function mockSettings(
  target: Page | BrowserContext,
  overrides: SettingsOverrides = {},
) {
  const body = buildSettings(overrides);
  await target.route(`${BACKEND_URL}/settings`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 200, json: body })
      : route.continue(),
  );
}

/** Reads one setting of the stack under test. */
export async function getSetting(
  request: APIRequestContext,
  key: string,
): Promise<string | undefined> {
  const res = await request.get(`${BACKEND_URL}/settings`);
  if (!res.ok()) {
    throw new Error(`GET ${BACKEND_URL}/settings answered ${res.status()}`);
  }
  const settings = await res.json();
  return (
    settings.mutableSettings?.find((s: { key: string }) => s.key === key)
      ?.value ??
    settings.unMutableSettings?.find(([k]: [string]) => k === key)?.[1]
  );
}
