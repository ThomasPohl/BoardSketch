import { expect, test } from '@playwright/test';

test('a circuit kept as reference confirms the board while it is reworked', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('button', { name: 'Open example' }).click();
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('button', { name: 'Keep circuit as reference' }).click();

  const summary = page.getByTestId('reference-summary');
  await expect(summary).toHaveText(/^✓ Same circuit as on /);
  await expect(summary).toHaveClass('ok');

  // Deleting a part changes the circuit; undo restores it.
  await page.locator('g.layer-components g.component').first().click();
  await page.keyboard.press('Delete');
  await expect(summary).toHaveText(/^1 change since /);
  await expect(summary).toHaveClass('changed');
  await page.keyboard.press('Control+z');
  await expect(summary).toHaveText(/^✓ Same circuit as on /);

  await summary.click();
  await page.getByRole('button', { name: 'Remove reference' }).click();
  await expect(summary).toBeHidden();
});
