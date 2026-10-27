import { expect, test } from '@playwright/test';

test('aplikacja się uruchamia i ma polski tytuł', async ({ page }) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page.goto('/');
  await expect(page).toHaveTitle('Planer Działki');
  await expect(page.getByRole('heading', { name: 'Planer Działki' })).toBeVisible();
  expect(bledy).toEqual([]);
});

test('brak poziomego przewijania', async ({ page }) => {
  await page.goto('/');
  const przewija = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(przewija).toBe(false);
});
