import { expect, test } from '@playwright/test';

test('draws a custom footprint, places it and edits it again', async ({ page }) => {
  await page.goto('/');
  const parts = page.locator('g.layer-components g.component');
  const before = await parts.count();

  await page.getByRole('button', { name: 'New footprint…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'New footprint' })).toBeVisible();

  // A footprint needs a name before it can be saved.
  const name = dialog.getByLabel('Name', { exact: true }).first();
  await name.fill('');
  await expect(dialog.getByText('Give the footprint a name.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await name.fill('Relay');
  await dialog.getByLabel('Designator').fill('K');

  // Draw a body: drag a rectangle on the canvas.
  await dialog.getByRole('button', { name: 'Rectangle' }).click();
  const canvas = dialog.getByRole('img', { name: 'Footprint drawing' });
  const box = await canvas.boundingBox();
  if (!box) {
    throw new Error('no canvas');
  }
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7, { steps: 5 });
  await page.mouse.up();
  await expect(canvas.locator('rect.shape-body')).toHaveCount(1);

  // Saving starts placing the new footprint.
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Place: Relay')).toBeVisible();
  await page.locator('svg.board').click({ position: { x: 120, y: 120 } });
  await expect(parts).toHaveCount(before + 1);

  // The part list offers it under "Own footprints" with an edit button.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Edit footprint “Relay”' }).click();
  await expect(dialog.getByRole('heading', { name: 'Edit footprint' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
});
