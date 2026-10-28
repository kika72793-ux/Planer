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
  await expect(page.locator('[data-typ="garage"] [data-testid="drzwi"]')).toHaveCount(1);
  await expect(page.getByTestId('symbol-studnia')).toHaveCount(1);
  await expect(page.getByTestId('symbol-szambo')).toHaveCount(1);
  await expect(page.locator('[data-typ="fence"] [data-testid="brama"]')).toHaveCount(2);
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
  await expect(panel).toContainText('garaż');
  await expect(panel.getByTestId('wymiary-obiektu')).toHaveText('3,00 m × 6,00 m');
  await expect(panel).toContainText('18,00 m²');

  // Drugi obiekt: zaznaczenie przechodzi.
  const w = await srodekObiektu(page, 'studnia-1');
  await page.mouse.click(w.x, w.y);
  await expect(page.locator('[data-id="studnia-1"]')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(garaz).not.toHaveAttribute('data-zaznaczony');
  await expect(panel.getByTestId('wymiary-obiektu')).toHaveText('średnica 1,00 m');
  await expect(panel).toContainText('nie wlicza się');

  // Kliknięcie poza obiektami (poza działką) odznacza.
  const rzut = await page.getByTestId('rzut').boundingBox();
  if (!rzut) throw new Error('brak rzutu');
  await page.mouse.click(rzut.x + 8, rzut.y + rzut.height / 2);
  await expect(page.locator('[data-zaznaczony]')).toHaveCount(0);
  await expect(panel).toHaveCount(0);

  // Z listy (klawiatura) i Escape.
  await page.getByRole('button', { name: 'wiata „wiata-1”' }).click();
  await expect(page.locator('[data-id="wiata-1"]')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(page.getByRole('button', { name: 'wiata „wiata-1”' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-zaznaczony]')).toHaveCount(0);
});

test('przesunięcie widoku nie zmienia zaznaczenia', async ({ page, isMobile }) => {
  test.skip(isMobile, 'przeciąganie myszą tylko na komputerze');
  const s = await srodekObiektu(page, 'garaz-1');
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + 60, s.y + 30, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('[data-zaznaczony]')).toHaveCount(0);
});

test('telefon: zaznaczenie rozwija zwinięty panel z obiektem', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'arkusz panelu tylko na telefonie');
  await page.getByRole('button', { name: 'Zwiń panel' }).click();
  const s = await srodekObiektu(page, 'dom-1');
  await page.mouse.click(s.x, s.y);
  await expect(page.getByTestId('panel-obiektu')).toBeVisible();
  await expect(page.getByTestId('panel-obiektu')).toContainText('dom');
});
