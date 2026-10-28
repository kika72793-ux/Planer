import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const panel = (page: Page) => page.getByTestId('panel-obiektu');

interface Zapisany {
  objects: { pos: [number, number]; size: [number, number]; rot: number; height: number }[];
  history: unknown[];
}

async function zapisz(page: Page): Promise<{ tekst: string; projekt: Zapisany }> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return { tekst, projekt: JSON.parse(tekst) as Zapisany };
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
  await page.getByRole('button', { name: 'dom „dom-1”' }).click();
  await expect(panel(page)).toBeVisible();
});

test('kryterium E2-06: dom na 4,00 m od granicy — 4,00 m w 2D i w panelu, w JSON 4000 mm po zapisie i wczytaniu', async ({
  page,
}) => {
  // Granica południowa (bok 1–2, od drogi) — domyślnie najbliższa? Wybieramy jawnie.
  await panel(page).getByLabel('Odległość od granicy').selectOption('0');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('12,00 m');
  await wpisz(page, 'Odległość', '4,00');

  await expect(panel(page).getByLabel('Odległość', { exact: true })).toHaveValue('4,00 m');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('4,00 m');
  await expect(panel(page).getByLabel('Położenie y')).toHaveValue('4,00 m');

  const { tekst, projekt } = await zapisz(page);
  expect(projekt.objects[0]?.pos).toEqual([5400, 4000]);
  expect(projekt.history).toHaveLength(1);

  // Wczytanie zapisanego pliku w świeżej karcie (bez autozapisu poprzedniej).
  await page.evaluate(() => indexedDB.deleteDatabase('planer-dzialki'));
  await page.goto('/');
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'zapisany.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tekst),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByRole('button', { name: 'dom „dom-1”' }).click();
  await panel(page).getByLabel('Odległość od granicy').selectOption('0');
  await expect(panel(page).getByLabel('Odległość', { exact: true })).toHaveValue('4,00 m');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('4,00 m');
  expect((await zapisz(page)).projekt.objects[0]?.pos).toEqual([5400, 4000]);
});

test('wybór boku zmienia odległość w panelu i na rzucie; domyślnie najbliższy bok', async ({
  page,
}) => {
  // Najbliższa jest granica wschodnia lub zachodnia (5,40 m).
  await expect(panel(page).getByLabel('Odległość', { exact: true })).toHaveValue('5,40 m');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('5,40 m');
  await panel(page).getByLabel('Odległość od granicy').selectOption('2');
  await expect(panel(page).getByLabel('Odległość', { exact: true })).toHaveValue('26,10 m');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('26,10 m');
  // Odległość od granicy N = 2,00 m → dom przesuwa się w górę.
  await wpisz(page, 'Odległość', '2');
  await expect(panel(page).getByLabel('Położenie y')).toHaveValue('36,10 m');
});

test('edycja położenia, wymiarów, obrotu i wysokości w panelu — każda jedną operacją', async ({
  page,
}) => {
  await wpisz(page, 'Położenie x', '6');
  await wpisz(page, 'Szerokość', '12,5');
  await wpisz(page, 'Obrót', '15');
  await wpisz(page, 'Wysokość', '3,5');
  const { projekt } = await zapisz(page);
  expect(projekt.objects[0]).toMatchObject({
    pos: [6000, 12_000],
    size: [12_500, 10_000],
    rot: 1500,
    height: 3500,
  });
  expect(projekt.history).toHaveLength(4);
  // Odrzucona zmiana: drzwi (4,00–5,00 m na ścianie N) nie mieszczą się w szerokości 4,50 m.
  await wpisz(page, 'Szerokość', '4,5');
  await expect(panel(page).getByRole('alert')).toContainText('poza ścianę');
  await expect(page.locator('main > [role="alert"], #panel-tresc > [role="alert"]')).toHaveCount(0);
});

test('wpis długości w trakcie przeciągania: „1,5” + Enter → dokładnie 1,50 m w kierunku ruchu', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'przeciąganie myszą z klawiaturą tylko na komputerze');
  const box = await page
    .locator('[data-testid="obiekt"][data-id="dom-1"] [data-testid="obrys-obiektu"]')
    .boundingBox();
  if (!box) throw new Error('brak domu');
  const s = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + 30, s.y + 1, { steps: 4 }); // w prawo (prawie dokładnie)
  await page.keyboard.type('1,5');
  await expect(page.getByTestId('wpis-dlugosci')).toHaveText('1,5 ↵');
  await page.keyboard.press('Enter');
  await page.mouse.up();
  const { projekt } = await zapisz(page);
  expect(projekt.objects[0]?.pos).toEqual([6900, 12_000]);
  expect(projekt.history).toHaveLength(1);
});
