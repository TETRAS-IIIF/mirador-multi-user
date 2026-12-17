import { defineConfig, devices } from '@playwright/test';

const TEST_MODE = process.env.TEST_MODE || 'light';
const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:4000';

export default defineConfig({
  testDir: './tests/e2e',
  // A missing element fails within seconds, not minutes.
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // A test that only passes on retry fails the run instead of hiding flakiness.
  failOnFlakyTests: !!process.env.CI,
  // GitHub's runners for public repositories have 4 vCPUs.
  workers: process.env.CI ? 4 : undefined,

  reporter: [
    process.env.CI ? ['github' as const] : ['list' as const],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],

  use: {
    baseURL,
    video: process.env.CI ? 'off' : 'retain-on-failure',
    trace: process.env.CI ? 'on-first-retry' : 'on',
    screenshot: 'only-on-failure',
    navigationTimeout: 30_000,
    actionTimeout: 15_000,
  },

  projects:
    TEST_MODE === 'full'
      ? [
          {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
          },
          {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'] },
          },
          {
            name: 'webkit',
            use: { ...devices['Desktop Safari'] },
          },
        ]
      : [
          {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'] },
          },
        ],
});
