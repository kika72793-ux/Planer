import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E15-02c — meble w rzucie 2D na wzorcu `meble-kolizje` (parter 16 mebli, piętro 2) z dodaną
 * wolną szafką `mebel-t`: zaznaczanie, przeciąganie z przyciąganiem (jedna operacja), obrót
 * (uchwyt, R), czerwony obrys przy kolizji, strefa dostępu, meble tylko aktywnej kondygnacji.
 */

const SCIEZKA = new URL('../wzorcowe/meble-kolizje.planer.json', import.meta.url);
const START = [5600, 1500] as const;

function projektZSzafka(): string {
  const p = JSON.parse(readFileSync(SCIEZKA, 'utf8')) as {
    objects: { id: string; floors?: { id: string; furniture: unknown[] }[] }[];
  };
  const dom = p.objects.find((o) => o.id === 'dom-1');
  dom?.floors
    ?.find((f) => f.id === 'dom-1-parter')
    ?.furniture.push({
      id: 'mebel-t',
      catalogId: 'szafka-dolna-60',
      pos: [...START],
      rot: 0,
      size: [600, 630, 850],
    });
  return JSON.stringify(p);
}

async function wczytaj(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'meble.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(projektZSzafka()),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  // Warstwa mebli doczytuje się leniwie (z katalogiem).
  await expect(page.locator('[data-testid="mebel"][data-id="mebel-t"]')).toBeVisible();
  await expect(page.getByTestId('mebel').first().locator('title')).toBeAttached();
}

const mebel = (page: Page, id = 'mebel-t') =>
  page.locator(`[data-testid="mebel"][data-id="${id}"]`);
const pozycja = async (page: Page, id = 'mebel-t') => ({
  pos: (await mebel(page, id).getAttribute('data-pos')) ?? '',
  rot: Number((await mebel(page, id).getAttribute('data-rot')) ?? NaN),
});

interface MebelPliku {
  id: string;
  pos: [number, number];
  rot: number;
  size: [number, number, number];
  catalogId: string;
}
async function zapisz(page: Page): Promise<MebelPliku[]> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  const p = JSON.parse(tekst) as {
    objects: { id: string; floors?: { id: string; furniture: MebelPliku[] }[] }[];
  };
  return p.objects.find((o) => o.id === 'dom-1')?.floors?.find((f) => f.id === 'dom-1-parter')
    ?.furniture as MebelPliku[];
}

/**
 * Środek rzutu mebla na ekranie i skala (px na mm) z obrysu domu (8000 mm, bez obwódki) —
 * obrys mebla ma różną grubość linii (zaznaczony, ostrzeżenie), więc nie nadaje się do skali.
 */
async function srodek(page: Page) {
  const r = await mebel(page).getByTestId('obrys-mebla').boundingBox();
  const dom = await page
    .locator('[data-testid="obiekt"][data-id="dom-1"]')
    .getByTestId('obrys-obiektu')
    .boundingBox();
  if (!r || !dom) throw new Error('brak mebla albo domu');
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, pxNaMm: (dom.width - 1.5) / 8000 };
}

/** Przeciągnięcie o (dx, dy) mm świata (oś y świata rośnie ku górze ekranu). */
async function przeciagnij(page: Page, dxMm: number, dyMm: number, alt = false) {
  const { x, y, pxNaMm } = await srodek(page);
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (dxMm * pxNaMm) / 2, y - (dyMm * pxNaMm) / 2, { steps: 4 });
  await page.mouse.move(x + dxMm * pxNaMm, y - dyMm * pxNaMm, { steps: 4 });
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
}

test('przeciągnięcie szafki pod ścianę: pos/rot = przyciagnijMebel, jedno „Cofnij” wraca', async ({
  page,
}) => {
  await wczytaj(page);
  expect(await pozycja(page)).toEqual({ pos: `${START[0]},${START[1]}`, rot: 0 });
  // Tył ~60 mm od lica ściany północnej (y = 300): kandydat pos.y ≈ 360, przyciąganie → 300.
  await przeciagnij(page, 0, -1140);
  const po = await zapisz(page);
  const szafka = po.find((m) => m.id === 'mebel-t');
  if (!szafka) throw new Error('brak szafki');
  expect(szafka.pos[1]).toBe(300);
  expect(szafka.rot).toBe(0);
  // Wynik jest dokładnie wynikiem `przyciagnijMebel` (równość na kandydacie z siatki — test
  // jednostkowy `mebleWidoku.test.ts`): tył do lica ściany, kierunek ściany, x z siatki 5 cm.
  expect(szafka.pos[0] % 50).toBe(0);
  expect(Math.abs(szafka.pos[0] - START[0])).toBeLessThanOrEqual(150);

  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  expect(await pozycja(page)).toEqual({ pos: `${START[0]},${START[1]}`, rot: 0 });
});

test('zaznaczenie mebla: strefa dostępu i uchwyt; R × 4 wraca do stanu początkowego', async ({
  page,
}) => {
  await wczytaj(page);
  await expect(page.getByTestId('strefa-dostepu')).toHaveCount(0);
  const { x, y } = await srodek(page);
  await page.mouse.click(x, y);
  await expect(mebel(page)).toHaveAttribute('data-zaznaczony', 'true');
  await expect(page.getByTestId('strefa-dostepu')).toHaveCount(1);
  await expect(page.getByTestId('uchwyt-mebla')).toBeVisible();

  const przed = await zapisz(page);
  await page.keyboard.press('r');
  await expect.poll(async () => (await pozycja(page)).rot).toBe(9000);
  for (let i = 0; i < 3; i++) await page.keyboard.press('r');
  await expect.poll(async () => (await pozycja(page)).rot).toBe(0);
  const po = await zapisz(page);
  expect(po.find((m) => m.id === 'mebel-t')).toEqual(przed.find((m) => m.id === 'mebel-t'));
});

test('obrót uchwytem co 15°', async ({ page }) => {
  await wczytaj(page);
  const { x, y, pxNaMm } = await srodek(page);
  await page.mouse.click(x, y);
  const uchwyt = await page.getByTestId('uchwyt-mebla').locator('circle').boundingBox();
  if (!uchwyt) throw new Error('brak uchwytu');
  const [ux, uy] = [uchwyt.x + uchwyt.width / 2, uchwyt.y + uchwyt.height / 2];
  // Obrót wskaźnika o ok. 20° wokół środka mebla → rot = 15°.
  const r = Math.hypot(ux - x, uy - y);
  const a = Math.atan2(uy - y, ux - x) - (20 * Math.PI) / 180;
  expect(pxNaMm).toBeGreaterThan(0);
  await page.mouse.move(ux, uy);
  await page.mouse.down();
  await page.mouse.move(x + r * Math.cos(a), y + r * Math.sin(a), { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await pozycja(page)).rot).toBe(1500);
  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  await expect.poll(async () => (await pozycja(page)).rot).toBe(0);
});

test('kolizja: czerwony obrys na meblu stołu i znika po odsunięciu (Alt wyłącza przyciąganie)', async ({
  page,
}) => {
  await wczytaj(page);
  await expect(mebel(page)).not.toHaveAttribute('data-ostrzezenie', 'true');
  // Stół (3000…4600 × 2500…3400) w układzie lokalnym; szafka z (5600, 1500) na środek stołu.
  await przeciagnij(page, 3800 - 5900, 2950 - 1815, true);
  await expect(mebel(page)).toHaveAttribute('data-ostrzezenie', 'true');
  await expect(mebel(page)).toHaveAttribute('data-rodzaje', /mebel/);
  await przeciagnij(page, 5900 - 3800, 1815 - 2950, true);
  await expect(mebel(page)).not.toHaveAttribute('data-ostrzezenie', 'true');
});

test('meble tylko aktywnej kondygnacji: mebel z piętra niewidoczny na parterze', async ({
  page,
}) => {
  await wczytaj(page);
  await expect(mebel(page, 'm-pietro')).toHaveCount(0);
  await page
    .getByTestId('przelacznik-kondygnacji')
    .getByRole('button', { name: 'Piętro', exact: true })
    .click();
  await expect(mebel(page, 'm-pietro')).toBeVisible();
  await expect(mebel(page)).toHaveCount(0);
});
