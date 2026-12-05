import { expect, type Page } from '@playwright/test';

// Fails the test on any uncaught error or console.error in the page, except failed
// requests for Google Fonts (expected offline) and the browser's own "Failed to load
// resource" lines for them.
export function watchForErrors(page: Page): () => void {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (/fonts\.(googleapis|gstatic)\.com|Failed to load resource|ERR_INTERNET_DISCONNECTED/i.test(text)) return;
    errors.push(`console.error: ${text}`);
  });
  return () => expect(errors, 'errors in the page').toEqual([]);
}

export async function createProject(page: Page, name: string) {
  await page.getByRole('button', { name: 'Create Project' }).click();
  await page.getByRole('textbox').fill(name);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/project\//);
}

// Adds a group and fills it with every picture of one example-library class.
export async function addGroupFromLibrary(page: Page, groupName: string, libraryClass: string, groupIndex: number) {
  await page.getByRole('button', { name: groupIndex === 0 ? 'Add Your First Group' : 'Add Group' }).click();
  await page.getByRole('textbox').fill(groupName);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: groupName, exact: true })).toBeVisible();

  await page.getByText('Pick Examples', { exact: true }).nth(groupIndex).click();
  await page.getByPlaceholder('Search, e.g. lion, banana, bus').fill(libraryClass);
  await page.getByRole('button', { name: libraryClass, exact: true }).click();
  await page.getByRole('button', { name: 'Select all' }).click();
  await page.getByRole('button', { name: /^Add Photos \(\d+\)$/ }).click();
  await expect(page.getByPlaceholder('Search, e.g. lion, banana, bus')).toBeHidden();
}

export async function trainProject(page: Page) {
  await page.getByRole('button', { name: '2. Training' }).click();
  await page.getByRole('button', { name: 'Train Model' }).click();
  // When training ends the app moves on to the Model tab.
  await expect(page.getByRole('heading', { name: 'Your AI is Ready!' })).toBeVisible();
}

// Tests the trained model on one example-library picture and returns what it shows.
export async function predictWithExample(page: Page, libraryClass: string, tile: number) {
  await page.getByRole('button', { name: '3. Model' }).click();
  // The picture being tested; a new pick replaces it (and clears the old result).
  const preview = page.getByAltText('Preview');
  const previous = (await preview.count()) ? await preview.getAttribute('src') : null;
  await page.getByText('Pick Example', { exact: true }).click();
  await page.getByPlaceholder('Search, e.g. lion, banana, bus').fill(libraryClass);
  await page.getByRole('button', { name: libraryClass, exact: true }).click();
  // Library pictures are named for screen readers, e.g. "banana, picture 3 of 30".
  const escaped = libraryClass.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await page.getByRole('button', { name: new RegExp(`^${escaped}, picture ${tile} of \\d+$`) }).click();
  if (previous) await expect(preview).not.toHaveAttribute('src', previous);
  const results = page.locator('div.bg-gray-50', { has: page.getByRole('heading', { name: 'Prediction Results' }) });
  await expect(results.getByText(/^\d+(\.\d)?%$/)).toBeVisible();
  const group = (await results.locator('p.text-xl').innerText()).trim();
  const confidence = parseFloat(await results.getByText(/^\d+(\.\d)?%$/).innerText());
  return { group, confidence };
}

// The Bias Challenge: pick bears and dogs, train, run the 4 tests.
export async function runBiasChallenge(page: Page) {
  await page.getByRole('button', { name: 'Start Challenge' }).click();
  for (let i = 0; i < 4; i++) {
    // Each picture is a button named by what it shows, e.g. "Black bear, on rocks".
    await page.getByRole('button', { name: /\bbear, /i }).nth(i).click();
    await page.getByRole('button', { name: /\bdog, /i }).nth(i).click();
  }
  await expect(page.getByText('Selected: 4/10')).toHaveCount(2);
  await page.getByRole('button', { name: 'Continue to Training' }).click();
  await page.getByRole('button', { name: 'Train Model' }).click();
  await page.getByRole('button', { name: 'Run All Tests' }).click();
  await expect(page.getByText(/^Passed: \d\/4/)).toBeVisible();
  for (let i = 1; i <= 4; i++) await expect(page.getByText(`Test ${i}`, { exact: true }).filter({ visible: true }).first()).toBeVisible();
}
