import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

const panel = (page: Page) => page.getByTestId('panel-obiektu');

interface Zapisany {
  objects: { pos: [number, number]; size: [number, number]; rot: number; height: number }[];
  history: unknown[];
}

async function zapisz(page: Page): Promise<{ tekst: string; projekt: Zapisany }> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return { tekst, projekt: JSON.parse(tekst) as Zapisany };
}

/** Pole odległości — etykieta zawiera nazwę wybranego boku („Odległość od: granica …”). */
const poleOdleglosci = (page: Page) => panel(page).getByLabel(/^Odległość od:/);

async function wpisz(page: Page, etykieta: string | RegExp, tekst: string) {
  const pole = panel(page).getByLabel(etykieta, { exact: typeof etykieta === 'string' });
  await pole.click();
  await pole.fill(tekst);
  await pole.press('Enter');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panel(page)).toBeVisible();
});

test('kryterium E2-06: dom na 4,00 m od granicy — 4,00 m w 2D i w panelu, w JSON 4000 mm po zapisie i wczytaniu', async ({
  page,
}) => {
  // Granica południowa (bok 1–2, od drogi) — domyślnie najbliższa? Wybieramy jawnie.
  await panel(page).getByLabel('Odległość od granicy').selectOption('0');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('12,00 m');
  await wpisz(page, /^Odległość od:/, '4,00');

  await expect(poleOdleglosci(page)).toHaveValue('4,00 m');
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
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await panel(page).getByLabel('Odległość od granicy').selectOption('0');
  await expect(poleOdleglosci(page)).toHaveValue('4,00 m');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('4,00 m');
  expect((await zapisz(page)).projekt.objects[0]?.pos).toEqual([5400, 4000]);
});

test('wybór boku zmienia odległość w panelu i na rzucie; domyślnie najbliższy bok', async ({
  page,
}) => {
  // Najbliższa jest granica wschodnia lub zachodnia (5,40 m).
  await expect(poleOdleglosci(page)).toHaveValue('5,40 m');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('5,40 m');
  await panel(page).getByLabel('Odległość od granicy').selectOption('2');
  await expect(poleOdleglosci(page)).toHaveValue('26,10 m');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('26,10 m');
  // Odległość od granicy N = 2,00 m → dom przesuwa się w górę.
  await wpisz(page, /^Odległość od:/, '2');
  await expect(panel(page).getByLabel('Położenie y')).toHaveValue('36,10 m');
});

test('edycja położenia, wymiarów, obrotu i wysokości w panelu — każda jedną operacją', async ({
  page,
}) => {
  await wpisz(page, 'Położenie x', '6');
  await wpisz(page, 'Szerokość', '12,5');
  await wpisz(page, 'Obrót', '15');
  await wpisz(page, 'Wysokość ścian', '3,5');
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

// Recenzja E2-06 (uwaga 3): bok domyślny nie przeskakuje po zatwierdzeniu.
test('bok domyślny zostaje po zatwierdzeniu odległości (dom nie zmienia boku pod polem)', async ({
  page,
}) => {
  const nazwa = await poleOdleglosci(page).evaluate((e) => e.getAttribute('id'));
  const etykieta = await page.locator(`label[for="${nazwa}"]`).textContent();
  await wpisz(page, /^Odległość od:/, '8');
  await expect(poleOdleglosci(page)).toHaveValue('8,00 m');
  expect(await page.locator(`label[for="${nazwa}"]`).textContent()).toBe(etykieta);
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('8,00 m');
});

// Recenzja E2-06 (uwagi 4–5): zły wpis, Ctrl+C, brak ruchu widoku po Enterze.
test('wpis w trakcie przeciągania: zły wpis daje podpowiedź, Ctrl+C nie dopisuje, po Enterze nic nie jedzie', async ({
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
  await page.mouse.move(s.x + 30, s.y, { steps: 4 });
  await page.keyboard.type('m');
  await page.keyboard.press('Enter');
  const wpis = page.getByTestId('wpis-dlugosci');
  await expect(wpis).toHaveAttribute('data-blad', /.+/);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('2');
  await page.keyboard.press('ControlOrMeta+c');
  await expect(wpis).toHaveText('2 ↵');
  await page.keyboard.press('Enter');
  const dzialka = await page.getByTestId('dzialka').boundingBox();
  // Dalszy ruch z wciśniętym przyciskiem nie przesuwa widoku.
  await page.mouse.move(s.x + 200, s.y + 80, { steps: 5 });
  expect(await page.getByTestId('dzialka').boundingBox()).toEqual(dzialka);
  await page.mouse.up();
  const { projekt } = await zapisz(page);
  expect(projekt.objects[0]?.pos).toEqual([7400, 12_000]);
  expect(projekt.history).toHaveLength(1);
});

test('obiekt nie naprzeciw boku: powód przy polu, projekt bez zmian', async ({ page }) => {
  // Wiata przy lewej krawędzi działki, granica S — wiata w rogu jest naprzeciw; przesuwamy ją
  // poza zasięg boku S (x < 0), a potem prosimy o odległość od S.
  await wpisz(page, 'Położenie x', '-12');
  await panel(page).getByLabel('Odległość od granicy').selectOption('0');
  await wpisz(page, /^Odległość od:/, '3');
  await expect(panel(page).getByRole('alert')).toContainText('naprzeciw');
  const { projekt } = await zapisz(page);
  expect(projekt.history).toHaveLength(1);
});

// E3-02 krok 4 (ADR-022): etykiety wysokości zależne od typu i wysokość całkowita (odczyt).
test('dom: „Wysokość ścian” i „Wysokość całkowita” (tylko do odczytu, ≈ 6,70 m, z opisem)', async ({
  page,
}) => {
  await expect(panel(page).getByLabel('Wysokość ścian', { exact: true })).toBeVisible();
  const calkowita = panel(page).getByLabel('Wysokość całkowita', { exact: true });
  await expect(calkowita).toHaveValue('6,70 m');
  await expect(calkowita).toHaveJSProperty('readOnly', true);
  await expect(calkowita).toHaveAccessibleDescription(/szczyt dachu łącznie z pokryciem/i);
});

test('zmiana wysokości ścian o 0,10 m zmienia wysokość całkowitą o 0,10 m', async ({ page }) => {
  const sciany = panel(page).getByLabel('Wysokość ścian', { exact: true });
  const calkowita = panel(page).getByLabel('Wysokość całkowita', { exact: true });
  const przed = Number((await sciany.inputValue()).replace(',', '.').replace(/[^\d.]/g, ''));
  await wpisz(page, 'Wysokość ścian', String(przed + 0.1).replace('.', ','));
  await expect(calkowita).toHaveValue('6,80 m');
});

test('wiata: „Wysokość słupów”, bez „Wysokość ścian”', async ({ page }) => {
  await page.getByRole('button', { name: 'Dodaj: wiata' }).click();
  await expect(panel(page).getByLabel('Wysokość słupów', { exact: true })).toBeVisible();
  await expect(panel(page).getByLabel('Wysokość ścian', { exact: true })).toHaveCount(0);
});

test('E23-13: fokus pola położenia podświetla narożnik na rzucie, podpis wyjaśnia, blur gasi', async ({
  page,
}) => {
  const znacznik = page.getByTestId('narozne-podswietlone');
  await expect(panel(page).getByTestId('podpis-polozenia')).toContainText(
    'narożnik domu przy obrocie 0°',
  );
  await expect(znacznik).toHaveCount(0);
  await panel(page).getByLabel('Położenie x', { exact: true }).focus();
  await expect(znacznik).toBeVisible();
  await expect(znacznik).toHaveAttribute('data-obiekt', 'dom-1');
  // Przejście x → y: znacznik zostaje; wyjście z pola go gasi.
  await panel(page).getByLabel('Położenie y', { exact: true }).focus();
  await expect(znacznik).toBeVisible();
  await panel(page).getByLabel('Szerokość', { exact: true }).focus();
  await expect(znacznik).toHaveCount(0);
});
