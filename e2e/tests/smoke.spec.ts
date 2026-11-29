import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('the app starts with a toolbar and an empty board', async ({ page }) => {
  await expect(page).toHaveTitle('BoardSketch');
  await expect(page.getByRole('toolbar').first()).toBeVisible();
  await expect(page.locator('g.component')).toHaveCount(0);
});

test('the example board shows parts, and New clears it again', async ({ page }) => {
  await page.getByRole('button', { name: 'Example' }).click();
  await expect(page.locator('g.component').first()).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'New' }).click();
  await expect(page.locator('g.component')).toHaveCount(0);
});

test('undo takes back loading the example', async ({ page }) => {
  await page.getByRole('button', { name: 'Example' }).click();
  await expect(page.locator('g.component').first()).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('g.component')).toHaveCount(0);
});

test('the optimize dialog opens and closes', async ({ page }) => {
  await page.getByRole('button', { name: 'Example' }).click();
  await page.getByRole('button', { name: 'Optimize…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Optimize layout' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
