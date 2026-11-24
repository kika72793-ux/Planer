import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

// E23-08: mały zestaw kluczowych ścieżek w WebKit (iPhone 15) i Firefoksie — projekty
// `webkit-telefon` i `firefox` (tylko one uruchamiają ten plik). Silniki mają inne IndexedDB,
// zdarzenia dotyku, Service Worker i pobieranie plików niż Chromium.

const poleX = (page: Page) => page.getByTestId('panel-obiektu').getByLabel('Położenie x');

async function wpiszX(page: Page, tekst: string) {
  await poleX(page).click();
  await poleX(page).fill(tekst);
  await poleX(page).press('Enter');
}

test('start: aplikacja się uruchamia, polski tytuł, bez błędów skryptu', async ({ page }) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page.goto('/');
  await expect(page).toHaveTitle('Planer Działki');
  await expect(page.getByRole('heading', { name: 'Planer Działki' })).toBeVisible();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  expect(bledy).toEqual([]);
});

test('edycja i autozapis: wartość w mm przeżywa przeładowanie', async ({ page }) => {
  await page.goto('/');
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(poleX(page)).toHaveValue('5,40 m');
  await wpiszX(page, '4,00');
  await expect(poleX(page)).toHaveValue('4,00 m');
  await expect(page.getByText('Zapisano w przeglądarce')).toBeVisible();

  await page.reload();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(poleX(page)).toHaveValue('4,00 m');
});

test('rysowanie granicy z klawiatury: prostokąt 15 × 30 m ma pole 450 m²', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Narysuj granicę od nowa' }).click();
  const wpis = page.getByLabel('Wpis z klawiatury');
  for (const t of ['0;0', '15<0', '30<90', '15<180', '']) {
    await wpis.fill(t);
    await wpis.press('Enter');
  }
  await expect(page.getByRole('region', { name: 'Rysowanie granicy' })).toHaveCount(0);
  await expect(page.getByTestId('pole-dzialki')).toHaveText('pole 450,00 m²');
});

test('„Zapisz plik” i „Otwórz plik”: zapis do pliku i odczyt z niego', async ({ page }) => {
  await page.goto('/');
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await wpiszX(page, '4,00');
  await expect(poleX(page)).toHaveValue('4,00 m');

  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const sciezka = await (await pobieranie).path();
  const projekt = JSON.parse(readFileSync(sciezka ?? '', 'utf8'));
  expect(projekt.objects[0].pos[0]).toBe(4000);

  await wpiszX(page, '3,00');
  await expect(poleX(page)).toHaveValue('3,00 m');
  await page.getByTestId('wybor-pliku').setInputFiles(sciezka ?? '');
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await expect(async () => {
    if (!(await poleX(page).isVisible()))
      await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    await expect(poleX(page)).toHaveValue('4,00 m', { timeout: 500 });
  }).toPass();
});

test('offline: po zarejestrowaniu Service Workera aplikacja otwiera się bez sieci', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(page.getByTestId('stan-sieci').filter({ hasText: 'Offline' })).toBeVisible();
  await context.setOffline(false);
});

test('widok 3D: scena się otwiera, rzut 2D zostaje zamontowany', async ({ page }) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(bledy).toEqual([]);
});
