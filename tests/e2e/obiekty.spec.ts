import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const WZORZEC = readFileSync(
  new URL('../wzorcowe/wszystkie-obiekty.planer.json', import.meta.url),
  'utf8',
);
const TYPY = [
  'house',
  'garage',
  'outbuilding',
  'carport',
  'gazebo',
  'terrace',
  'driveway',
  'parking',
  'septic',
  'well',
  'fence',
];

async function otworzWzorzec(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wszystkie-obiekty.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

/** Środek obrysu obiektu na ekranie (współrzędne strony). */
async function srodekObiektu(page: Page, id: string) {
  const box = await page
    .locator(`[data-testid="obiekt"][data-id="${id}"] [data-testid="obrys-obiektu"]`)
    .boundingBox();
  if (!box) throw new Error(`brak obrysu ${id}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.beforeEach(async ({ page }) => {
  await otworzWzorzec(page);
});

test('kryterium E2-04: wszystkie typy są narysowane i rozróżnialne', async ({ page }) => {
  const obiekty = page.getByTestId('obiekt');
  await expect(obiekty).toHaveCount(TYPY.length);
  const typy = await obiekty.evaluateAll((g) => g.map((x) => x.getAttribute('data-typ')));
  expect(new Set(typy)).toEqual(new Set(TYPY));
  // Każdy obiekt ma widoczny kształt; wygląd (wypełnienie + obrys + kreska) różny dla typów.
  const wyglady = await obiekty.evaluateAll((g) =>
    g.map((x) => {
      const k = x.querySelector('[data-testid="obrys-obiektu"], [data-testid="linia-ogrodzenia"]');
      if (!(k instanceof SVGGraphicsElement)) return null;
      const s = getComputedStyle(k);
      const b = k.getBBox();
      return {
        widoczny: b.width > 0 || b.height > 0,
        wyglad: `${s.fill}|${s.stroke}|${s.strokeDasharray}`,
      };
    }),
  );
  expect(wyglady.every((w) => w?.widoczny)).toBe(true);
  expect(new Set(wyglady.map((w) => w?.wyglad)).size).toBe(TYPY.length);
  // Okap domu przerywany, otwory na ścianach, symbole instalacji, bramy w ogrodzeniu.
  await expect(page.locator('[data-typ="house"] [data-testid="okap"]')).toHaveAttribute(
    'stroke-dasharray',
    '5 4',
  );
  await expect(page.locator('[data-typ="house"] [data-testid="drzwi"]')).toHaveCount(1);
  await expect(page.locator('[data-typ="house"] [data-testid="okno"]')).toHaveCount(1);
  await expect(page.locator('[data-typ="garage"] [data-testid="drzwi"]')).toHaveCount(1);
  await expect(page.getByTestId('symbol-studnia')).toHaveCount(1);
  await expect(page.getByTestId('symbol-szambo')).toHaveCount(1);
  await expect(page.locator('[data-typ="fence"] [data-testid="brama"]')).toHaveCount(2);
});

// Recenzja E2-04 (uwaga 2): ogrodzenie po granicy działki różni się od niej wzorem kreski.
test('ogrodzenie odróżnia się od granicy działki wzorem, nie tylko kolorem', async ({ page }) => {
  const wzor = (sel: string) =>
    page
      .locator(sel)
      .first()
      .evaluate((e) => getComputedStyle(e).strokeDasharray);
  const plot = await wzor('[data-testid="linia-ogrodzenia"]');
  const granica = await wzor('[data-testid="dzialka"]');
  expect(plot).not.toBe('none');
  expect(plot).not.toBe(granica);
});

// Recenzja E2-04 (uwaga 3): etykieta obiektu ma białą obwódkę — czytelna na liniach połaci.
test('etykiety obiektów mają obwódkę', async ({ page }) => {
  const etykieta = page.getByTestId('etykieta-obiektu').first();
  await expect(etykieta).toBeVisible();
  const styl = await etykieta.evaluate((e) => {
    const s = getComputedStyle(e);
    return { paintOrder: s.paintOrder, stroke: s.stroke, szer: s.strokeWidth };
  });
  expect(styl.paintOrder).toMatch(/^stroke/);
  expect(styl.stroke).toBe('rgb(255, 255, 255)');
  expect(parseFloat(styl.szer)).toBeGreaterThanOrEqual(2);
});

test('linia ogrodzenia przy dużym przybliżeniu jest przycięta do widoku', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'przybliżanie kółkiem myszy tylko na komputerze');
  // Przybliżamy kółkiem wokół lewej krawędzi działki — ogrodzenie zostaje w widoku.
  for (let i = 0; i < 12; i++) {
    const box = await page.getByTestId('linia-ogrodzenia').boundingBox();
    const rzut = await page.getByTestId('rzut').boundingBox();
    if (!box || !rzut) throw new Error('brak ogrodzenia w widoku');
    await page.mouse.move(Math.max(rzut.x + 5, box.x + 1), rzut.y + rzut.height / 2);
    await page.mouse.wheel(0, -600);
  }
  expect(Number(await page.getByTestId('rzut').getAttribute('data-skala'))).toBeGreaterThan(5);
  const d = (await page.getByTestId('linia-ogrodzenia').getAttribute('d')) ?? '';
  const liczby = [...d.matchAll(/-?\d+(\.\d+)?/g)].map((m) => Math.abs(Number(m[0])));
  expect(liczby.length).toBeGreaterThan(0);
  // Przycięte do widoku z marginesem 100 px — bez współrzędnych rzędu setek tysięcy px.
  expect(Math.max(...liczby)).toBeLessThan(3000);
});

test('kliknięcie w cienką linię ogrodzenia (kilka px obok) ją zaznacza', async ({ page }) => {
  const box = await page.getByTestId('linia-ogrodzenia').boundingBox();
  if (!box) throw new Error('brak ogrodzenia');
  // Lewa krawędź działki: ogrodzenie biegnie po x = box.x (+ grubość linii); 4 px obok, w działce.
  await page.mouse.click(box.x + 1 + 4, box.y + box.height * 0.3);
  await expect(page.locator('[data-id="ogrodzenie-1"]')).toHaveAttribute('data-zaznaczony', 'true');
});

test('tryb rysowania: kliknięcie w obiekt dodaje narożnik, a nie zaznacza', async ({ page }) => {
  await page.getByRole('button', { name: 'Narysuj granicę od nowa' }).click();
  const s = await srodekObiektu(page, 'garaz-1');
  await page.mouse.click(s.x, s.y);
  await expect(page.getByTestId('liczba-punktow')).toContainText('Narożniki: 1');
  await expect(page.locator('[data-zaznaczony]')).toHaveCount(0);
});

test('Escape w polu tekstowym nie odznacza; wczytanie innego pliku odznacza', async ({ page }) => {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await page.getByLabel('Wierzchołek 1: x').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-id="dom-1"]')).toHaveAttribute('data-zaznaczony', 'true');
  // Ten sam plik (z tym samym „dom-1”) wczytany ponownie — zaznaczenie nie przechodzi.
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'drugi.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await expect(page.locator('[data-zaznaczony]')).toHaveCount(0);
});

test('kliknięcie zaznacza obiekt i otwiera panel; kliknięcie obok i Escape odznaczają', async ({
  page,
}) => {
  const garaz = page.locator('[data-testid="obiekt"][data-id="garaz-1"]');
  const s = await srodekObiektu(page, 'garaz-1');
  await page.mouse.click(s.x, s.y);
  await expect(garaz).toHaveAttribute('data-zaznaczony', 'true');
  await expect(page.locator('[data-testid="obiekt"][data-zaznaczony]')).toHaveCount(1);
  const panel = page.getByTestId('panel-obiektu');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('garaż', { ignoreCase: true });
  await expect(panel.getByLabel('Szerokość', { exact: true })).toHaveValue('3,00 m');
  await expect(panel.getByLabel('Głębokość', { exact: true })).toHaveValue('6,00 m');
  await expect(panel).toContainText('18,00 m²');

  // Drugi obiekt: zaznaczenie przechodzi.
  const w = await srodekObiektu(page, 'studnia-1');
  await page.mouse.click(w.x, w.y);
  await expect(page.locator('[data-id="studnia-1"]')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(garaz).not.toHaveAttribute('data-zaznaczony');
  await expect(panel.getByLabel('Średnica', { exact: true })).toHaveValue('1,00 m');
  await expect(panel.getByLabel('Szerokość', { exact: true })).toHaveCount(0);
  await expect(panel).toContainText('nie wlicza się');

  // Kliknięcie poza obiektami (poza działką) odznacza.
  const rzut = await page.getByTestId('rzut').boundingBox();
  if (!rzut) throw new Error('brak rzutu');
  await page.mouse.click(rzut.x + 8, rzut.y + rzut.height / 2);
  await expect(page.locator('[data-zaznaczony]')).toHaveCount(0);
  await expect(panel).toHaveCount(0);

  // Z listy (klawiatura) i Escape.
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="wiata-1"]').click();
  await expect(page.locator('[data-id="wiata-1"]')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(page.locator('[aria-label="Obiekty"] [data-obiekt-id="wiata-1"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-zaznaczony]')).toHaveCount(0);
});

test('przeciąganie po pustym miejscu przesuwa widok i niczego nie zaznacza', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'przeciąganie myszą tylko na komputerze');
  const rzut = await page.getByTestId('rzut').boundingBox();
  if (!rzut) throw new Error('brak rzutu');
  const przed = await srodekObiektu(page, 'garaz-1');
  // Lewy skraj rzutu — poza działką.
  await page.mouse.move(rzut.x + 10, rzut.y + rzut.height / 2);
  await page.mouse.down();
  await page.mouse.move(rzut.x + 70, rzut.y + rzut.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('[data-zaznaczony]')).toHaveCount(0);
  const po = await srodekObiektu(page, 'garaz-1');
  expect(po.x - przed.x).toBeCloseTo(60, 0);
  await expect(page.getByText('zmian w historii: 0')).toBeVisible();
});

test('telefon: zaznaczenie rozwija zwinięty panel z obiektem', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'arkusz panelu tylko na telefonie');
  await page.getByRole('button', { name: 'Zwiń panel' }).click();
  const s = await srodekObiektu(page, 'dom-1');
  await page.mouse.click(s.x, s.y);
  await expect(page.getByTestId('panel-obiektu')).toBeVisible();
  await expect(page.getByTestId('panel-obiektu')).toContainText('dom', { ignoreCase: true });
});
