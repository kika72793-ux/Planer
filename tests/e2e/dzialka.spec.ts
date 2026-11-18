import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

async function wpisz(page: Page, etykieta: string | RegExp, tekst: string) {
  const pole = page.getByLabel(etykieta);
  await pole.click();
  await pole.fill(tekst);
  await pole.press('Enter');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('kryterium E1-06: bok 20,80 → 21,00 m daje dokładnie 21000 mm, cofnij przywraca', async ({
  page,
}) => {
  const bok = page.getByLabel(/^Bok 1–2/);
  await expect(bok).toHaveValue('20,80 m');
  await wpisz(page, /^Bok 1–2/, '21,00');
  await expect(bok).toHaveValue('21,00 m');
  await expect(page.getByLabel('Wierzchołek 2: x')).toHaveValue('21,00 m');
  await expect(page.getByTestId('etykieta-wymiaru').first()).toHaveText('21,00 m');

  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const plik = JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8'));
  expect(plik.site.boundary[1]).toEqual([21000, 0]);

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(bok).toHaveValue('20,80 m');
  await expect(page.getByLabel('Wierzchołek 2: x')).toHaveValue('20,80 m');
});

test('kąt w wierzchołku i współrzędne wpisywane liczbowo', async ({ page }) => {
  await wpisz(page, 'Kąt w wierzchołku 1', '85');
  await expect(page.getByLabel('Kąt w wierzchołku 1')).toHaveValue('85°');
  await wpisz(page, 'Wierzchołek 3: y', '50,00');
  await expect(page.getByLabel('Wierzchołek 3: y')).toHaveValue('50,00 m');
});

test('zmiana dająca samoprzecięcie granicy jest odrzucana z powodem', async ({ page }) => {
  await wpisz(page, 'Kąt w wierzchołku 2', '10');
  // 5. recenzja (D6): jeden komunikat, przy polu — bez powtórzenia ze ścieżką pola.
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText('przecina się');
  await expect(page.getByRole('alert')).not.toContainText('site.');
  await expect(page.getByRole('button', { name: 'Cofnij' })).toBeDisabled();
});

test('wstawianie i usuwanie wierzchołka', async ({ page }) => {
  await page.getByRole('button', { name: 'Wstaw wierzchołek w środku boku 1–2' }).click();
  await expect(page.getByTestId(/^wierzcholek-/)).toHaveCount(5);
  await expect(page.getByLabel('Wierzchołek 2: x')).toHaveValue('10,40 m');
  await expect(page.getByTestId('wymiar')).toHaveCount(5);
  await page.getByRole('button', { name: 'Usuń wierzchołek 2' }).click();
  await expect(page.getByTestId(/^wierzcholek-/)).toHaveCount(4);
  await expect(page.getByLabel(/^Bok 1–2/)).toHaveValue('20,80 m');
});
