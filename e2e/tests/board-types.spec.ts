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

  // Tripad is plated through: from the component side a copper ring on every hole and
  // only the outline of each group of three; from the copper side the groups themselves
  await type.selectOption('tripad');
  await expect(board.locator('rect')).toHaveCount(20 * 10);
  await expect(board.locator('rect.strip-outline')).toHaveCount(20 * 10);
  await expect(board.locator('circle.strip')).toHaveCount(30 * 20);
  const copperSide = page.getByRole('button', { name: 'Copper side (mirrored)' });
  await copperSide.click();
  await expect(board.locator('rect.strip')).toHaveCount(20 * 10);
  await expect(board.locator('circle')).toHaveCount(0);
  await copperSide.click();

  // The bus board brings its size: 17 × 19 holes, 2 × 5 short strips in the edge rows,
  // 17 × 5 blocks of three, two buses, and a large pad in every corner
  await type.selectOption('busboard');
  await expect(page.getByLabel('Columns', { exact: true })).toHaveValue('17');
  await expect(page.getByLabel('Rows', { exact: true })).toHaveValue('19');
  // It is plated through as well: from the component side the strips are only outlined,
  // with a ring on each of their 311 holes next to the four large pads
  await expect(board.locator('rect.strip-outline')).toHaveCount(2 * 5 + 17 * 5 + 2);
  await expect(board.locator('circle')).toHaveCount(311 + 4);
  await page.getByRole('button', { name: 'Copper side (mirrored)' }).click();
  // From the copper side: a ring on every strip hole, joined by narrower traces
  await expect(board.locator('rect.strip')).toHaveCount(2 * 5 + 17 * 5 + 2);
  await expect(board.locator('circle')).toHaveCount(311 + 4);
  await expect(board.locator('rect.strip').first()).toHaveAttribute('height', '0.504');
  await page.getByRole('button', { name: 'Copper side (mirrored)' }).click();
});

test('solder blobs join adjacent holes, but not on a breadboard', async ({ page }) => {
  await page.goto('/');
  const type = page.getByLabel('Board type');
  await type.selectOption('perfboard');

  // Pads are drawn row by row: the 6th and 7th pad of row D (30 columns per row)
  const pads = page.locator('svg.board .layer-static .strips circle');
  const a = await pads.nth(3 * 30 + 5).boundingBox();
  const b = await pads.nth(3 * 30 + 6).boundingBox();
  if (!a || !b) {
    throw new Error('pads not found');
  }
  const between = {
    x: (a.x + a.width / 2 + b.x + b.width / 2) / 2,
    y: (a.y + a.height / 2 + b.y + b.height / 2) / 2,
  };
  const tool = page.getByRole('button', { name: 'Solder blob' });
  await tool.click();
  await page.mouse.click(between.x, between.y);
  await expect(page.locator('svg.board .layer-wires .blob')).toHaveCount(1);

  // Clicking the same spot again removes the blob
  await page.mouse.click(between.x, between.y);
  await expect(page.locator('svg.board .layer-wires .blob')).toHaveCount(0);

  await type.selectOption('breadboard');
  await expect(tool).toBeDisabled();
});
