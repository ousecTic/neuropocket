import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import {
  watchForErrors,
  createProject,
  addGroupFromLibrary,
  trainProject,
  predictWithExample,
  runBiasChallenge,
} from './helpers';

test('a teacher can build, train and test a project', async ({ page }) => {
  const noErrors = watchForErrors(page);
  await page.goto('/');
  await createProject(page, 'Fruit or bus');
  await addGroupFromLibrary(page, 'Fruit', 'banana', 0);
  await addGroupFromLibrary(page, 'Bus', 'school bus', 1);
  await expect(page.getByText('You have 2 groups with 60 images.')).toBeVisible();

  await trainProject(page);

  // One picture of each: the model must tell them apart, and be fairly sure.
  const banana = await predictWithExample(page, 'banana', 3);
  expect(banana.group).toBe('Fruit');
  expect(banana.confidence).toBeGreaterThan(60);
  const bus = await predictWithExample(page, 'school bus', 3);
  expect(bus.group).toBe('Bus');
  expect(bus.confidence).toBeGreaterThan(60);

  // The project is saved: still there after a reload.
  await page.goto('/');
  await expect(page.getByText('Fruit or bus')).toBeVisible();
  noErrors();
});

test('the Bias Challenge trains and runs its tests', async ({ page }) => {
  const noErrors = watchForErrors(page);
  await page.goto('/#/challenge');
  await runBiasChallenge(page);
  noErrors();
});

// Browsers stop animation frames for a page in the background (a phone's screen
// locks, the teacher switches app). Training used to wait on them and froze there.
test('training finishes while the page is in the background', async ({ page }) => {
  const noErrors = watchForErrors(page);
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => 0;
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
    Object.defineProperty(document, 'hidden', { get: () => true });
  });
  await page.goto('/#/challenge');
  await runBiasChallenge(page);
  noErrors();
});

test('the app works offline after the first visit', async ({ page, context, browserName }) => {
  // Playwright supports service workers in Chromium only.
  test.skip(browserName !== 'chromium', 'service workers are only testable in Chromium');
  const noErrors = watchForErrors(page);
  await page.goto('/');
  // The service worker downloads everything for offline use once the model has loaded.
  await expect(page.getByText('App ready to work offline')).toBeVisible({ timeout: 2 * 60 * 1000 });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'My Projects' })).toBeVisible();

  // A project with example-library pictures, trained and tested, all offline.
  await createProject(page, 'Offline');
  await addGroupFromLibrary(page, 'Lemons', 'lemon', 0);
  await addGroupFromLibrary(page, 'Pizzas', 'pizza', 1);
  await trainProject(page);
  const lemon = await predictWithExample(page, 'lemon', 5);
  expect(lemon.group).toBe('Lemons');

  await page.goto('/#/challenge');
  await runBiasChallenge(page);
  noErrors();
});

// The single-file build that is shared to open straight from disk (file://).
const offlineFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist-offline/index.html');
test('the offline single-file version works from disk', async ({ page }) => {
  test.skip(!fs.existsSync(offlineFile), 'run `npm run build:offline` first');
  const noErrors = watchForErrors(page);
  await page.goto(pathToFileURL(offlineFile).href + '#/challenge');
  await runBiasChallenge(page);
  noErrors();
});
