import { expect, test } from '@playwright/test';

// E5-03: PWA i tryb offline. W buildzie `--mode e2e` SW rejestruje się tylko po
// localStorage `planer-sw=1` (inne testy działają bez cache).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
});

test('manifest dostępny i poprawny, ikony istnieją', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  );
  const odp = await request.get('/manifest.webmanifest');
  expect(odp.ok()).toBe(true);
  const m = await odp.json();
  expect(m).toMatchObject({ name: 'Planer Działki', lang: 'pl', display: 'standalone' });
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(['192x192', '512x512', '512x512']);
  expect(m.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true);
  for (const i of m.icons) expect((await request.get(i.src)).ok()).toBe(true);
});

test('bez sieci: aplikacja się otwiera, edycja i zapis przeżywają przeładowanie', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(page.getByTestId('stan-sieci').filter({ hasText: 'Offline' })).toBeVisible();

  await page.getByRole('button', { name: /^Dodaj: garaż/ }).click();
  await expect(page.locator('[aria-label="Obiekty"] [data-obiekt-id="garaz-1"]')).toBeVisible();
  await expect(page.getByText('Zapisano w przeglądarce')).toBeVisible();

  await page.reload();
  await expect(page.locator('[aria-label="Obiekty"] [data-obiekt-id="garaz-1"]')).toBeVisible();

  // ULDK zawsze z sieci: offline daje istniejący komunikat z propozycją rysowania ręcznego.
  await page.getByLabel('Identyfikator działki').fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByRole('button', { name: 'Narysuj granicę ręcznie' })).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByTestId('stan-sieci').filter({ hasText: 'Offline' })).toHaveCount(0);
});
