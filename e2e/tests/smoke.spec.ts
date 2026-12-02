import { expect, type Page, test } from '@playwright/test';

/** Runs a command from the File menu in the header. */
async function fileMenu(page: Page, item: string) {
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('button', { name: item, exact: true }).click();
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

test('the view tabs switch between board, schematic and assembly', async ({ page }) => {
  await fileMenu(page, 'Open example');
  const tabs = page.getByRole('group', { name: 'Main view' });

  await tabs.getByRole('button', { name: 'Schematic' }).click();
  await expect(page.locator('svg.schematic-svg')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select' })).toBeHidden();

  await tabs.getByRole('button', { name: 'Assembly' }).click();
  await expect(page.locator('svg.schematic-svg')).toBeHidden();
  await expect(tabs.getByRole('button', { name: 'Assembly' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Optimize…' })).toBeHidden();

  await tabs.getByRole('button', { name: 'Board' }).click();
  await expect(page.getByRole('button', { name: 'Optimize…' })).toBeVisible();
});

test('the output menu offers the exports of the current view', async ({ page }) => {
  await fileMenu(page, 'Open example');
  await page.getByRole('button', { name: 'Output' }).click();
  await expect(page.getByRole('button', { name: 'Shopping list' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'SVG image' })).toBeHidden();
  await page.keyboard.press('Escape');

  const tabs = page.getByRole('group', { name: 'Main view' });
  await tabs.getByRole('button', { name: 'Schematic' }).click();
  await page.getByRole('button', { name: 'Output' }).click();
  await expect(page.getByRole('button', { name: 'SVG image' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Shopping list' })).toBeVisible();
});
