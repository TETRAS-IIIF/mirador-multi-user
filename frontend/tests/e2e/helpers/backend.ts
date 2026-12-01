import { BrowserContext, expect, Page } from '@playwright/test';
import { BACKEND_URL } from './settings';

/**
 * Makes every backend call the test did not mock answer 599 and records it,
 * so a page that starts calling a new route fails the test with the URL
 * instead of reaching the real backend (which answers 401 to the fake token
 * and logs the test user out).
 *
 * Register it BEFORE the test's own mocks: Playwright tries the most recently
 * registered route first, so the mocks win and only unmocked calls land here.
 */
export async function guardBackend(target: Page | BrowserContext) {
  const unmocked: string[] = [];
  await target.route(`${BACKEND_URL}/**`, (route) => {
    const call = `${route.request().method()} ${route.request().url()}`;
    unmocked.push(call);
    console.warn(`[e2e] backend call not mocked: ${call}`);
    return route.fulfill({ status: 599, body: 'backend call not mocked' });
  });
  return {
    unmocked,
    expectNone: () =>
      expect(unmocked, 'backend calls the test did not mock').toEqual([]),
  };
}
