import { expect, type Page, test } from '@playwright/test';

/** Runs a command from the File menu in the header. */
async function fileMenu(page: Page, item: string) {
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('button', { name: item }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('the app starts with a toolbar and a starter board', async ({ page }) => {
  await expect(page).toHaveTitle(/BoardSketch/);
  await expect(page.getByRole('toolbar').first()).toBeVisible();
  await expect(page.locator('g.component').first()).toBeVisible();
});

test('the example board shows parts, and New clears it again', async ({ page }) => {
  await fileMenu(page, 'Open example');
  await expect(page.locator('g.component').first()).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await fileMenu(page, 'New');
  await expect(page.locator('g.component')).toHaveCount(0);
});

test('the optimize dialog opens and closes', async ({ page }) => {
  await fileMenu(page, 'Open example');
  await page.getByRole('button', { name: 'Optimize…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Optimize layout' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
