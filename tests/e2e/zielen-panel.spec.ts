import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

interface ObiektPliku {
  id: string;
  type: string;
  pos?: [number, number];
  size?: [number, number];
  height?: number;
  kind?: string;
}
interface Zapisany {
  objects: ObiektPliku[];
  history: { op: { type: string } }[];
}

const panel = (page: Page) => page.getByTestId('panel-obiektu');
const dodaj = (page: Page, nazwa: string) => page.getByRole('button', { name: `Dodaj: ${nazwa}` });
const historia = (page: Page, n: number) => page.getByText(`zmian w historii: ${n}`);

async function zapisz(page: Page): Promise<Zapisany> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as Zapisany;
}

async function wpisz(page: Page, etykieta: string, tekst: string) {
  const pole = panel(page).getByLabel(etykieta, { exact: true });
  await pole.click();
  await pole.fill(tekst);
  await pole.press('Enter');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('paleta opisuje zieleń: ø 4,00 m, wys. 6,00 m oraz ø 1,50 m, wys. 1,50 m', async ({
  page,
}) => {
  await expect(dodaj(page, 'drzewo')).toContainText('ø 4,00 m, wys. 6,00 m');
  await expect(dodaj(page, 'krzew')).toContainText('ø 1,50 m, wys. 1,50 m');
});

test('drzewo: średnica korony, wysokość i rodzaj — każda zmiana jedną operacją, cofnij przywraca', async ({
  page,
}) => {
  await dodaj(page, 'drzewo').click();
  await expect(historia(page, 1)).toBeVisible();
  await expect(panel(page)).toContainText('drzewo', { ignoreCase: true });
  await expect(panel(page).getByLabel('Średnica korony', { exact: true })).toHaveValue('4,00 m');
  await expect(panel(page).getByLabel('Wysokość', { exact: true })).toHaveValue('6,00 m');
  await expect(panel(page).getByLabel('Rodzaj', { exact: true })).toHaveValue('deciduous');
  // Okrągły obiekt: bez osobnej szerokości, głębokości i obrotu.
  await expect(panel(page).getByLabel('Szerokość', { exact: true })).toHaveCount(0);
  await expect(panel(page).getByLabel('Głębokość', { exact: true })).toHaveCount(0);
  await expect(panel(page).getByLabel('Obrót', { exact: true })).toHaveCount(0);

  await wpisz(page, 'Średnica korony', '5,5');
  await expect(historia(page, 2)).toBeVisible();
  await wpisz(page, 'Wysokość', '8');
  await expect(historia(page, 3)).toBeVisible();
  await panel(page).getByLabel('Rodzaj', { exact: true }).selectOption('conifer');
  await expect(historia(page, 4)).toBeVisible();

  const p = await zapisz(page);
  expect(p.history.map((h) => h.op.type)).toEqual([
    'addObject',
    'batch',
    'setHeight',
    'setAttributes',
  ]);
  expect(p.objects.find((o) => o.id === 'drzewo-1')).toMatchObject({
    type: 'tree',
    size: [5500, 5500],
    height: 8000,
    kind: 'conifer',
  });

  const cofnij = page.getByRole('button', { name: 'Cofnij' });
  await cofnij.click();
  await expect(panel(page).getByLabel('Rodzaj', { exact: true })).toHaveValue('deciduous');
  await cofnij.click();
  await expect(panel(page).getByLabel('Wysokość', { exact: true })).toHaveValue('6,00 m');
  await cofnij.click();
  await expect(panel(page).getByLabel('Średnica korony', { exact: true })).toHaveValue('4,00 m');
});

test('krzew: średnica korony i wysokość, bez rodzaju; zapis w mm całkowitych', async ({ page }) => {
  await dodaj(page, 'krzew').click();
  await expect(panel(page)).toContainText('krzew', { ignoreCase: true });
  await expect(panel(page).getByLabel('Rodzaj', { exact: true })).toHaveCount(0);
  await expect(panel(page).getByLabel('Obrót', { exact: true })).toHaveCount(0);
  await wpisz(page, 'Średnica korony', '2,05');
  await expect(historia(page, 2)).toBeVisible();
  await wpisz(page, 'Wysokość', '120 cm');
  await expect(historia(page, 3)).toBeVisible();

  const p = await zapisz(page);
  const krzew = p.objects.find((o) => o.id === 'krzew-1');
  expect(krzew).toMatchObject({ type: 'shrub', size: [2050, 2050], height: 1200 });
  expect(Number.isInteger(krzew?.height)).toBe(true);

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(panel(page).getByLabel('Wysokość', { exact: true })).toHaveValue('1,50 m');
});

test('zmiana średnicy korony zachowuje środek (pos ±1 mm), jedno cofnij przywraca', async ({
  page,
}) => {
  await dodaj(page, 'drzewo').click();
  await expect(historia(page, 1)).toBeVisible();
  const przed = (await zapisz(page)).objects.find((o) => o.id === 'drzewo-1');
  const [x0, y0] = przed?.pos ?? [0, 0];
  const [d0] = przed?.size ?? [0, 0];

  await wpisz(page, 'Średnica korony', '5,51');
  // resize + move w jednej operacji: jeden wpis w historii.
  await expect(historia(page, 2)).toBeVisible();
  const po = await zapisz(page);
  expect(po.history.map((h) => h.op.type)).toEqual(['addObject', 'batch']);
  const drzewo = po.objects.find((o) => o.id === 'drzewo-1');
  expect(drzewo?.size).toEqual([5510, 5510]);
  const [x1, y1] = drzewo?.pos ?? [0, 0];
  expect(Number.isInteger(x1) && Number.isInteger(y1)).toBe(true);
  expect(Math.abs(x1 + 2755 - (x0 + d0 / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(y1 + 2755 - (y0 + d0 / 2))).toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(historia(page, 1)).toBeVisible();
  await expect(panel(page).getByLabel('Średnica korony', { exact: true })).toHaveValue('4,00 m');
  const wrocone = (await zapisz(page)).objects.find((o) => o.id === 'drzewo-1');
  expect(wrocone?.pos).toEqual([x0, y0]);
});

test('zmiana zaznaczenia drzewa nie zostawia alertu z poprzedniego panelu', async ({ page }) => {
  await dodaj(page, 'drzewo').click();
  await dodaj(page, 'drzewo').click();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="drzewo-1"]').click();
  await expect(panel(page)).toContainText('Drzewo 1');
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="drzewo-2"]').click();
  await expect(panel(page)).toContainText('Drzewo 2');
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
});
