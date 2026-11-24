import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E13-02c — panel pomieszczenia (wzorzec `pomieszczenia-prostokat-3-pokoje`: pokoje 25,56 /
 * 19,43 / 19,43 m², suma pól pokoi 64,41 m²): nazwa i funkcja jako nadpisanie, trwałość nazwy po
 * przesunięciu ściany, cofnięcie, tabela metraży, obsługa klawiaturą.
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/pomieszczenia-prostokat-3-pokoje.planer.json', import.meta.url),
  'utf8',
);

interface Zapisany {
  objects: {
    id: string;
    points?: number[][];
    floors?: { rooms: { id: string; at: number[]; name?: string; use?: string }[] }[];
  }[];
}

async function wczytaj(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'pokoje.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapisz(page: Page): Promise<Zapisany> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as Zapisany;
}

const pokoje = (page: Page) => page.getByTestId('pokoj');
const panel = (page: Page) => page.getByTestId('panel-pomieszczen');
const nadpisania = async (page: Page) =>
  (await zapisz(page)).objects.find((o) => o.id === 'dom-1')?.floors?.[0]?.rooms ?? [];

async function zaznaczPierwszyPokoj(page: Page) {
  await expect(pokoje(page)).toHaveCount(3);
  await pokoje(page).first().click();
  await expect(pokoje(page).first()).toHaveAttribute('data-zaznaczony', 'true');
  await expect(panel(page)).toBeVisible();
}

test('tabela metraży zgodna ze wzorcem i z dopiskiem o normie', async ({ page }) => {
  await wczytaj(page);
  await zaznaczPierwszyPokoj(page);
  const wiersze = panel(page).getByTestId('wiersz-metrazu');
  await expect(wiersze).toHaveCount(3);
  await expect(wiersze.first()).toContainText('25,56 m²');
  await expect(wiersze.nth(1)).toContainText(/19,4[23] m²/);
  await expect(panel(page).getByTestId('suma-metrazy')).toHaveText('64,41 m²');
  await expect(panel(page)).toContainText(
    'powierzchnia użytkowa — orientacyjnie, PN-ISO 9836 do weryfikacji',
  );
});

test('nazwa nadana w panelu przetrwa przesunięcie ściany; cofnij usuwa nadpisanie', async ({
  page,
}) => {
  await wczytaj(page);
  await zaznaczPierwszyPokoj(page);
  const nazwa = panel(page).getByLabel('Nazwa pomieszczenia');
  await nazwa.fill('Salon testowy');
  await nazwa.press('Enter');

  const po = await nadpisania(page);
  expect(po).toHaveLength(1);
  expect(po[0]?.name).toBe('Salon testowy');
  await expect(pokoje(page).first().locator('title')).toContainText('Salon testowy');
  await expect(panel(page).getByTestId('wiersz-metrazu').first()).toContainText('Salon testowy');

  // Przesunięcie ściany działowej (przeciągnięcie) zmienia metraż, ale nie nazwę.
  const sciana = page
    .locator('[data-testid="obiekt"][data-id="sciana-1"] [data-testid="pas-sciany"]')
    .first();
  const pudlo = await sciana.boundingBox();
  if (!pudlo) throw new Error('Brak ściany działowej na rzucie');
  const x = pudlo.x + pudlo.width / 2;
  const y = pudlo.y + pudlo.height * 0.8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y, { steps: 10 });
  await page.mouse.up();
  const przed = (await zapisz(page)).objects.find((o) => o.id === 'sciana-1')?.points?.[0]?.[0];
  expect(przed).not.toBe(9000);
  await expect(pokoje(page).first().locator('title')).toContainText('Salon testowy');
  expect(await nadpisania(page)).toHaveLength(1);

  // Cofnięcia: przesunięcia ściany, potem nadania nazwy — nadpisanie znika.
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  expect(await nadpisania(page)).toEqual([]);
  await expect(pokoje(page).first().locator('title')).not.toContainText('Salon testowy');
});

test('funkcja pokoju i „Usuń nadpisanie”', async ({ page }) => {
  await wczytaj(page);
  await zaznaczPierwszyPokoj(page);
  await panel(page).getByLabel('Funkcja pomieszczenia').selectOption('kitchen');
  const po = await nadpisania(page);
  expect(po.map((r) => r.use)).toEqual(['kitchen']);
  await expect(panel(page).getByLabel('Nazwa pomieszczenia')).toHaveValue('Kuchnia');

  await panel(page).getByRole('button', { name: 'Usuń nadpisanie' }).click();
  expect(await nadpisania(page)).toEqual([]);
  await expect(panel(page).getByLabel('Nazwa pomieszczenia')).toHaveValue('Pomieszczenie 1');
});

test('panel osiągalny klawiaturą (role i etykiety)', async ({ page }) => {
  await wczytaj(page);
  await zaznaczPierwszyPokoj(page);
  const nazwa = panel(page).getByLabel('Nazwa pomieszczenia');
  await nazwa.focus();
  await expect(nazwa).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Gabinet');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const funkcja = panel(page).getByRole('combobox', { name: 'Funkcja pomieszczenia' });
  await expect(funkcja).toBeVisible();
  await expect(
    panel(page).getByRole('table', { name: 'Metraże pomieszczeń kondygnacji' }),
  ).toBeVisible();
  expect((await nadpisania(page))[0]?.name).toBe('Gabinet');
});
