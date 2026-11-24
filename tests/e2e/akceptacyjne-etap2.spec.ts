import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/**
 * Bramka etapu 2 (docs/PLAN.md) i „Testy akceptacyjne” 1 i 2 (docs/SPECYFIKACJA-I-ROADMAPA.md):
 * 1. Dom na 4,00 m od granicy pokazuje 4,00 m w 2D, w panelu i po ponownym wczytaniu.
 * 2. Przesunięcie o 1 cm zmienia wymiar dokładnie o 0,01 m, bez zaokrągleń w JSON.
 */

const TRAPEZ_ZRODLO = JSON.parse(
  readFileSync(
    new URL('../wzorcowe/dzialka-trapez-dom-i-wiata-przy-skosie.planer.json', import.meta.url),
    'utf8',
  ),
) as { objects: { id: string; pos: [number, number] }[] };

/** Trapez z ukośnym bokiem 1 (od (40 m, 0) do (25 m, 20 m)); dom przesunięty naprzeciw tego boku. */
const TRAPEZ = {
  ...TRAPEZ_ZRODLO,
  objects: TRAPEZ_ZRODLO.objects.map((o) => (o.id === 'dom-1' ? { ...o, pos: [18_000, 5000] } : o)),
};

interface Obiekt {
  id: string;
  type: string;
  pos?: [number, number];
  rot?: number;
  roof?: { type: string };
  walls?: { side: number; openings: { id: string; kind: string }[] }[];
}
interface Zapisany {
  objects: Obiekt[];
  history: unknown[];
}

const panel = (page: Page) => page.getByTestId('panel-obiektu');
const poleOdleglosci = (page: Page) => panel(page).getByLabel(/^Odległość od:/);
const etykieta = (page: Page) => page.getByTestId('etykieta-odleglosci');
const obiekt = (page: Page, id: string) => page.locator(`[data-testid="obiekt"][data-id="${id}"]`);

async function zapisz(page: Page): Promise<{ tekst: string; projekt: Zapisany }> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return { tekst, projekt: JSON.parse(tekst) as Zapisany };
}

async function wczytaj(page: Page, tekst: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'akceptacyjny.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tekst),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

/** Wczytanie w świeżej karcie (bez autozapisu poprzedniej sesji). */
async function wczytajPonownie(page: Page, tekst: string) {
  await page.evaluate(() => indexedDB.deleteDatabase('planer-dzialki'));
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytaj(page, tekst);
}

async function wpisz(page: Page, etykietaPola: string | RegExp, tekst: string) {
  const pole = panel(page).getByLabel(etykietaPola, { exact: typeof etykietaPola === 'string' });
  await pole.click();
  await pole.fill(tekst);
  await pole.press('Enter');
}

/** Liczba mm → tekst pola w metrach z przecinkiem („4010” → „4,01”). */
const wMetrach = (mm: number) => (mm / 1000).toFixed(2).replace('.', ',');

const calkowite = (p: [number, number] | undefined) =>
  expect(p?.every((v) => Number.isInteger(v))).toBe(true);

async function wybierzDom(page: Page, id = 'dom-1') {
  await page.locator(`[aria-label="Obiekty"] [data-obiekt-id="${id}"]`).click();
  await expect(panel(page)).toBeVisible();
}

const PRZYPADKI = [
  { nazwa: 'dom prosty, granica S', plik: null, bok: '0', obrot: null, pos: [5400, 4000] },
  { nazwa: 'dom obrócony o 30°, granica S', plik: null, bok: '0', obrot: '30', pos: null },
  { nazwa: 'dom obrócony o 30°, granica W', plik: null, bok: '3', obrot: '30', pos: null },
  {
    nazwa: 'działka z bokiem ukośnym, dom prosty',
    plik: 'trapez',
    bok: '1',
    obrot: null,
    pos: null,
  },
  {
    nazwa: 'działka z bokiem ukośnym, dom obrócony o 30°',
    plik: 'trapez',
    bok: '1',
    obrot: '30',
    pos: null,
  },
] as const;

for (const przypadek of PRZYPADKI) {
  test(`Test akceptacyjny 1: dom na 4,00 m od granicy — 2D, panel i ponowne wczytanie (${przypadek.nazwa})`, async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    if (przypadek.plik === 'trapez') await wczytaj(page, JSON.stringify(TRAPEZ));
    await wybierzDom(page);
    if (przypadek.obrot) await wpisz(page, 'Obrót', przypadek.obrot);
    await panel(page).getByLabel('Odległość od granicy').selectOption(przypadek.bok);
    await wpisz(page, /^Odległość od:/, '4,00');

    await expect(poleOdleglosci(page)).toHaveValue('4,00 m');
    await expect(etykieta(page)).toHaveText('4,00 m');

    const { tekst, projekt } = await zapisz(page);
    const dom = projekt.objects.find((o) => o.id === 'dom-1');
    calkowite(dom?.pos);
    if (przypadek.pos) expect(dom?.pos).toEqual(przypadek.pos);
    if (przypadek.obrot) expect(dom?.rot).toBe(Number(przypadek.obrot) * 100);
    // W samym tekście pliku pos to liczby całkowite (bez kropki dziesiętnej).
    expect(tekst).not.toMatch(/"pos":\s*\[[^\]]*\./);

    await wczytajPonownie(page, tekst);
    await wybierzDom(page);
    await panel(page).getByLabel('Odległość od granicy').selectOption(przypadek.bok);
    await expect(poleOdleglosci(page)).toHaveValue('4,00 m');
    await expect(etykieta(page)).toHaveText('4,00 m');
    const po = (await zapisz(page)).projekt.objects.find((o) => o.id === 'dom-1');
    expect(po?.pos).toEqual(dom?.pos);
    expect(po?.rot).toBe(dom?.rot);
  });
}

test.describe('Test akceptacyjny 2: przesunięcie o 1 cm', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await wybierzDom(page);
    await panel(page).getByLabel('Odległość od granicy').selectOption('0');
    await wpisz(page, /^Odległość od:/, '4,00');
    await expect(etykieta(page)).toHaveText('4,00 m');
  });

  test('Test akceptacyjny 2: pole położenia +0,01 m zmienia wymiar o 0,01 m, a pos o 10 mm', async ({
    page,
  }) => {
    await wpisz(page, 'Położenie y', '4,01');
    await expect(etykieta(page)).toHaveText('4,01 m');
    await expect(poleOdleglosci(page)).toHaveValue('4,01 m');
    const { projekt, tekst } = await zapisz(page);
    expect(projekt.objects[0]?.pos).toEqual([5400, 4010]);
    expect(tekst).not.toMatch(/"pos":\s*\[[^\]]*\./);
    // W dół o 1 cm wraca dokładnie do 4,00 m.
    await wpisz(page, 'Położenie y', '4,00');
    await expect(etykieta(page)).toHaveText('4,00 m');
    expect((await zapisz(page)).projekt.objects[0]?.pos).toEqual([5400, 4000]);
  });

  test('Test akceptacyjny 2: 40 kolejnych przesunięć o 1 cm — bez kumulacji błędu', async ({
    page,
  }) => {
    for (let i = 1; i <= 40; i++) {
      const mm = 4000 + 10 * i;
      await wpisz(page, 'Położenie y', wMetrach(mm));
      await expect(etykieta(page)).toHaveText(`${wMetrach(mm)} m`);
      if (i % 10 === 0) {
        const { projekt, tekst } = await zapisz(page);
        expect(projekt.objects[0]?.pos).toEqual([5400, mm]);
        expect(tekst).not.toMatch(/"pos":\s*\[[^\]]*\./);
      }
    }
    for (let i = 39; i >= 0; i--) {
      const mm = 4000 + 10 * i;
      await wpisz(page, 'Położenie y', wMetrach(mm));
    }
    await expect(etykieta(page)).toHaveText('4,00 m');
    const { projekt, tekst } = await zapisz(page);
    expect(projekt.objects[0]?.pos).toEqual([5400, 4000]);
    expect(projekt.history).toHaveLength(1 + 80);
    // Plik po powrocie wczytuje się i daje 4,00 m.
    await wczytajPonownie(page, tekst);
    await wybierzDom(page);
    await panel(page).getByLabel('Odległość od granicy').selectOption('0');
    await expect(etykieta(page)).toHaveText('4,00 m');
  });

  test('Test akceptacyjny 2: przeciągnięcie z Shiftem (siatka 1 cm) — 5 razy +1 cm daje +50 mm', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'przeciąganie myszą z Shiftem tylko na komputerze');
    const rzut = page.getByTestId('rzut');
    const srodek = async () => {
      const box = await obiekt(page, 'dom-1').getByTestId('obrys-obiektu').boundingBox();
      const r = await rzut.boundingBox();
      if (!box || !r) throw new Error('brak domu');
      const x0 = Math.max(box.x, r.x);
      const x1 = Math.min(box.x + box.width, r.x + r.width);
      const y0 = Math.max(box.y, r.y);
      const y1 = Math.min(box.y + box.height, r.y + r.height);
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    };
    for (let i = 0; i < 40; i++) {
      const s = await srodek();
      await page.mouse.move(s.x, s.y);
      await page.mouse.wheel(0, -800);
      if ((await rzut.getAttribute('data-skala')) === '10') break;
    }
    expect(await rzut.getAttribute('data-skala')).toBe('10'); // 1 cm = 100 px
    // Odległość od granicy S rośnie ze zwrotem y; ekran ma y odwrócone: w górę ekranu = +y.
    for (let i = 1; i <= 5; i++) {
      const s = await srodek();
      await page.keyboard.down('Shift');
      await page.mouse.move(s.x, s.y);
      await page.mouse.down();
      await page.mouse.move(s.x, s.y - 100, { steps: 12 });
      await page.mouse.up();
      await page.keyboard.up('Shift');
      await expect(page.getByText(`zmian w historii: ${1 + i}`)).toBeVisible();
      const mm = 4000 + 10 * i;
      // Przy przybliżeniu 1 cm = 100 px etykieta jest poza kadrem — sprawdzamy pole w panelu.
      await expect(poleOdleglosci(page)).toHaveValue(`${wMetrach(mm)} m`);
    }
    const { projekt, tekst } = await zapisz(page);
    expect(projekt.objects[0]?.pos).toEqual([5400, 4050]);
    expect(tekst).not.toMatch(/"pos":\s*\[[^\]]*\./);
  });
});

test('Bramka etapu 2: edytor z domem (ściany, otwory, dach), wiatą i garażem', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();

  await page.getByRole('button', { name: 'Dodaj: dom' }).click();
  await expect(obiekt(page, 'dom-2')).toHaveAttribute('data-zaznaczony', 'true');
  await panel(page).getByRole('button', { name: 'Dodaj okno — ściana południowa' }).click();
  await panel(page).getByRole('button', { name: 'Dodaj drzwi — ściana północna' }).click();
  await expect(obiekt(page, 'dom-2').getByTestId('okno')).toHaveCount(1);
  await expect(obiekt(page, 'dom-2').getByTestId('drzwi')).toHaveCount(1);
  await expect(panel(page).getByTestId('sciana-0')).toBeVisible();
  await panel(page).getByLabel('Typ dachu').selectOption('hip');
  await expect(panel(page).getByLabel('Typ dachu')).toHaveValue('hip');
  await expect(obiekt(page, 'dom-2').getByTestId('okap')).toHaveCount(1);

  await page.getByRole('button', { name: 'Dodaj: garaż' }).click();
  await expect(obiekt(page, 'garaz-1')).toHaveAttribute('data-zaznaczony', 'true');
  await page.getByRole('button', { name: 'Dodaj: wiata' }).click();
  await expect(obiekt(page, 'wiata-1')).toHaveAttribute('data-zaznaczony', 'true');

  for (const [id, typ] of [
    ['dom-1', 'house'],
    ['dom-2', 'house'],
    ['garaz-1', 'garage'],
    ['wiata-1', 'carport'],
  ] as const) {
    await expect(obiekt(page, id)).toHaveAttribute('data-typ', typ);
    await expect(obiekt(page, id).getByTestId('obrys-obiektu')).toBeAttached();
  }

  const { projekt, tekst } = await zapisz(page);
  const typy = Object.fromEntries(projekt.objects.map((o) => [o.id, o]));
  expect(typy['garaz-1']?.type).toBe('garage');
  expect(typy['wiata-1']?.type).toBe('carport');
  const dom2 = typy['dom-2'];
  expect(dom2?.type).toBe('house');
  expect(dom2?.roof?.type).toBe('hip');
  const otwory = (dom2?.walls ?? []).flatMap((s) => s.openings.map((o) => o.kind));
  expect(otwory.sort()).toEqual(['door', 'window']);

  // Po ponownym wczytaniu wszystko wraca na rzut.
  await wczytajPonownie(page, tekst);
  for (const id of ['dom-1', 'dom-2', 'garaz-1', 'wiata-1'])
    await expect(obiekt(page, id)).toHaveCount(1);
  await expect(obiekt(page, 'dom-2').getByTestId('okno')).toHaveCount(1);
  await expect(obiekt(page, 'dom-2').getByTestId('drzwi')).toHaveCount(1);
  await expect(obiekt(page, 'dom-2').getByTestId('okap')).toHaveCount(1);
});
