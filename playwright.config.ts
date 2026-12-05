import { defineConfig, devices } from '@playwright/test';

// End-to-end tests: e2e/*.spec.ts drive the built app (dist/, served by `vite
// preview`) the way a teacher uses it, in the three browser engines on phone-sized
// screens. Build first: `npm run build && npm run build:offline`, then `npm run e2e`.
const CI = !!process.env.CI;
// Test an app already served elsewhere (e.g. from inside a container) instead of
// starting `vite preview`.
const externalURL = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'e2e',
  timeout: 3 * 60 * 1000,
  expect: { timeout: 60 * 1000 },
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: externalURL || 'http://localhost:4173',
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Chrome on Android (also stands in for the Android app's WebView and Edge).
    { name: 'chromium', use: { ...devices['Pixel 7'] } },
    // Safari on iPhone.
    { name: 'webkit', use: { ...devices['iPhone 13'] } },
    // Firefox has no mobile emulation; a phone-sized window instead.
    { name: 'firefox', use: { browserName: 'firefox', viewport: { width: 412, height: 915 } } },
  ],
  webServer: externalURL
    ? undefined
    : {
        command: 'npm run preview -- --port 4173 --strictPort',
        url: 'http://localhost:4173',
        reuseExistingServer: !CI,
      },
});
