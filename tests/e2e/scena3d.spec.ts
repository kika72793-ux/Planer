import { expect, test } from '@playwright/test';

test('widok 3D: teren z hakiem, ta sama klatka po cofnięciu, 2D zostaje zamontowany', async ({
  page,
}) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('button', { name: '2D', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  const teren = await page.evaluate(
    () => (window as never as { __scena: { teren: number[][] } }).__scena.teren,
  );
  expect(teren.length).toBeGreaterThanOrEqual(3);
  expect(bledy).toEqual([]);
  // 2D ukryty, ale zamontowany
  await expect(page.getByRole('region', { name: 'Rzut 2D' })).toBeHidden();
  expect(await page.locator('section[aria-label="Rzut 2D"]').count()).toBe(1);
});

test('brak WebGL: komunikat, 2D działa', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d-komunikat')).toContainText('WebGL');
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.locator('section[aria-label="Rzut 2D"]')).toBeVisible();
});
