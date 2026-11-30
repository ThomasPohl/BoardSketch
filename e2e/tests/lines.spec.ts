import { expect, type Page, test } from '@playwright/test';

/*
 * Inserting and deleting columns and rows at the coordinate labels, on the
 * example board (NE555 blinker, 30 × 20).
 */

/** The hit area along the labels with the given tooltip. */
const zone = (page: Page, title: string) =>
  page.locator('rect.line-zone').filter({ hasText: new RegExp(`^${title}$`) });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('button', { name: 'Open example' }).click();
  await expect(page.getByText('30 × 20 holes')).toBeVisible();
});

test('inserts a column at the labels and undoes it', async ({ page }) => {
  await zone(page, 'Insert a column before 1').click();
  await expect(page.getByText('31 × 20 holes')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByText('30 × 20 holes')).toBeVisible();
});

test('asks before deleting a column with a part on it', async ({ page }) => {
  // J1 (pin header) sits in column 2.
  await zone(page, 'Delete column 2').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Delete column 2?' })).toBeVisible();
  await expect(dialog.getByText('J1 (5V)')).toBeVisible();

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('30 × 20 holes')).toBeVisible();

  await zone(page, 'Delete column 2').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('29 × 20 holes')).toBeVisible();
});

test('deletes an empty column without asking', async ({ page }) => {
  await zone(page, 'Delete column 30').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('29 × 20 holes')).toBeVisible();
});

test('refuses to insert a row between the pins of the IC', async ({ page }) => {
  await zone(page, 'Insert a row between I and J').click();
  await expect(page.getByRole('status').filter({ hasText: 'U1' })).toBeVisible();
  await expect(page.getByText('30 × 20 holes')).toBeVisible();
});
