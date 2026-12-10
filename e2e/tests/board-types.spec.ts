import { expect, test } from '@playwright/test';

test('the board type switches the copper pattern', async ({ page }) => {
  await page.goto('/');
  const board = page.locator('svg.board .layer-static .strips');
  const type = page.getByLabel('Board type');

  // Default: stripboard, one strip per row of the 30 × 20 board
  await expect(type).toHaveValue('stripboard');
  await expect(board.locator('rect')).toHaveCount(20);

  await type.selectOption('perfboard');
  await expect(board.locator('rect')).toHaveCount(0);
  await expect(board.locator('circle')).toHaveCount(30 * 20);

  // Rails on rows A, B, P, Q and (the next section starts at row R) R, S,
  // plus two columns of five holes in every column
  await type.selectOption('breadboard');
  await expect(board.locator('circle')).toHaveCount(0);
  await expect(board.locator('rect')).toHaveCount(6 + 2 * 30);

  await type.selectOption('tripad');
  await expect(board.locator('rect')).toHaveCount(20 * 10);

  // The bus board brings its size: 17 × 19 holes, 2 × 5 short strips in the edge rows,
  // 17 × 5 blocks of three, two buses, and a large pad in every corner
  await type.selectOption('busboard');
  await expect(page.getByLabel('Columns', { exact: true })).toHaveValue('17');
  await expect(page.getByLabel('Rows', { exact: true })).toHaveValue('19');
  await expect(board.locator('rect')).toHaveCount(2 * 5 + 17 * 5 + 2);
  await expect(board.locator('circle')).toHaveCount(4);
});
