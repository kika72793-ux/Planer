import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/**
 * E2-11 (ADR-020), kryteria: projekt ze starego formatu (v6) wczytany przez interfejs ma te
 * same otwory na ścianach o tych samych nazwach geograficznych; dom „L” zrobiony w panelu —
 * okno dodane kliknięciem na ścianę wycięcia trafia na właściwą ścianę; zapis i ponowne
 * wczytanie „L” daje ten sam obrys. Wartości z pliku wzorcowego policzone ręcznie (DZIENNIK).
 */
const panel = (page: Page) => page.getByTestId('panel-obiektu');
const wzorzec = (nazwa: string) =>
  readFileSync(new URL(`../wzorcowe/${nazwa}`, import.meta.url), 'utf8');

async function wczytaj(page: Page, tresc: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'projekt.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tresc),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapisz(page: Page): Promise<Record<string, unknown>> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8'));
}

async function zwinPanel(page: Page) {
  const zwin = page.getByRole('button', { name: 'Zwiń panel' });
  if (await zwin.isVisible()) await zwin.click();
}
async function rozwinPanel(page: Page) {
  const rozwin = page.getByRole('button', { name: 'Rozwiń panel' });
  if (await rozwin.isVisible()) await rozwin.click();
  await expect(panel(page)).toBeVisible();
}

interface ObiektPliku {
  id: string;
  outline?: number[][];
  walls: { side: number; openings: { id: string; at: number }[] }[];
}
const obiekt = (p: Record<string, unknown>, id: string) =>
  (p.objects as ObiektPliku[]).find((o) => o.id === id);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('projekt v6 z otworami na 4 ścianach: te same otwory na ścianach o tych samych nazwach', async ({
  page,
}) => {
  await wczytaj(page, wzorzec('stary-format-v6-sciany.planer.json'));
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panel(page)).toBeVisible();

  // v6: S — okno-1, drzwi-1; E — okno-2; N — okno-3, okno-4; W — drzwi-2 (dom 12 × 9 m, north 0).
  const oczekiwane: [number, string, string[]][] = [
    [0, 'ściana południowa', ['okno-1', 'drzwi-1']],
    [1, 'ściana wschodnia', ['okno-2']],
    [2, 'ściana północna', ['okno-3', 'okno-4']],
    [3, 'ściana zachodnia', ['drzwi-2']],
  ];
  for (const [bok, nazwa, ids] of oczekiwane) {
    const sciana = page.getByTestId(`sciana-${bok}`);
    await expect(sciana).toContainText(nazwa);
    await expect(sciana.locator('[data-testid^="otwor-"]')).toHaveCount(ids.length);
    for (const id of ids) await expect(sciana.getByTestId(`otwor-${id}`)).toBeVisible();
    await expect(page.getByTestId(`flaga-${bok}`)).toHaveAttribute('data-z-otworami', 'true');
  }
  await expect(page.getByTestId('sciana-4')).toHaveCount(0);

  // `at` przeliczone na obieg przeciwny do zegara (N i W): okno-3 9,80 m, okno-4 2,50 m,
  // drzwi-2 2,10 m; S i E bez zmian.
  const at = (id: string) =>
    panel(page).getByLabel(`${id}: od lewego narożnika (z zewnątrz)`, { exact: true });
  await expect(at('okno-1')).toHaveValue('1,00 m');
  await expect(at('drzwi-1')).toHaveValue('5,00 m');
  await expect(at('okno-2')).toHaveValue('2,00 m');
  await expect(at('okno-3')).toHaveValue('9,80 m');
  await expect(at('okno-4')).toHaveValue('2,50 m');
  await expect(at('drzwi-2')).toHaveValue('2,10 m');

  // Garaż obrócony o 90°: okno z v6 (strona W) jest na ścianie południowej (3), drzwi (N) —
  // na zachodniej (2).
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="garaz-1"]').click();
  await expect(page.getByTestId('sciana-3')).toContainText('ściana południowa');
  await expect(page.getByTestId('sciana-3').getByTestId('otwor-okno-1')).toBeVisible();
  await expect(page.getByTestId('sciana-2')).toContainText('ściana zachodnia');
  await expect(page.getByTestId('sciana-2').getByTestId('otwor-drzwi-1')).toBeVisible();

  // Zapis daje plik w aktualnym formacie z numerami boków.
  const plik = await zapisz(page);
  expect(plik.schemaVersion).toBe(19);
  expect(
    obiekt(plik, 'dom-1')
      ?.walls.map((s) => s.side)
      .sort(),
  ).toEqual([0, 1, 2, 3]);
});

test('projekt wzorcowy v7 „L”: 6 ścian z otworami, zapis i ponowne wczytanie dają ten sam obrys', async ({
  page,
}) => {
  const tresc = wzorzec('dom-L-szesc-scian.planer.json');
  const wzorcowy = JSON.parse(tresc) as Record<string, unknown>;
  await wczytaj(page, tresc);
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panel(page)).toBeVisible();
  await expect(page.getByTestId('sciana-6')).toHaveCount(0);
  const ids = ['okno-1', 'okno-2', 'okno-3', 'okno-4', 'drzwi-1', 'okno-5'];
  for (const [k, id] of ids.entries()) {
    await expect(page.getByTestId(`sciana-${k}`).getByTestId(`otwor-${id}`)).toBeVisible();
  }

  const zapis1 = await zapisz(page);
  expect(obiekt(zapis1, 'dom-1')?.outline).toEqual(obiekt(wzorcowy, 'dom-1')?.outline);

  await wczytaj(page, JSON.stringify(zapis1));
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(page.getByTestId('sciana-5')).toBeVisible();
  const zapis2 = await zapisz(page);
  expect(obiekt(zapis2, 'dom-1')?.outline).toEqual(obiekt(wzorcowy, 'dom-1')?.outline);
  expect(obiekt(zapis2, 'dom-1')?.walls).toEqual(obiekt(zapis1, 'dom-1')?.walls);
});

test('dom „L” z panelu: okno kliknięte na ścianie wycięcia trafia na ścianę 3, zapis i wczytanie zachowują obrys', async ({
  page,
}) => {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('radio', { name: '„L”', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zmień kształt' }).click();
  await expect(page.getByTestId('sciana-5')).toBeVisible();

  await panel(page).getByRole('button', { name: 'Okno kliknięciem' }).click();
  await zwinPanel(page);

  // Dom demo 10 × 10 m, wycięcie 3,3 × 3,3 m: ściana 3 biegnie po x = 6700, od y = 6700 do 10 000.
  // Drzwi (ściana 4, y = 10 000) wskazują, po której stronie ekranu leży północ.
  const dom = page.locator('[data-testid="obiekt"][data-id="dom-1"]');
  const obrys = await dom.getByTestId('obrys-obiektu').boundingBox();
  const drzwi = await dom.getByTestId('drzwi').boundingBox();
  if (!obrys || !drzwi) throw new Error('brak geometrii domu');
  const polnocNaDole = drzwi.y + drzwi.height / 2 > obrys.y + obrys.height / 2;
  const skala = obrys.width / 10_000;
  const naEkranY = (y: number) =>
    polnocNaDole ? obrys.y + y * skala : obrys.y + obrys.height - y * skala;
  // Środek ściany (y = 8350), kilka pikseli w stronę wycięcia (na zewnątrz ściany).
  const x = obrys.x + 6700 * skala + 4;
  await page.mouse.click(x, naEkranY(8350));

  await rozwinPanel(page);
  await expect(page.getByTestId('sciana-3').getByTestId('otwor-okno-1')).toBeVisible();
  for (const k of [0, 1, 2, 4, 5]) {
    await expect(page.getByTestId(`sciana-${k}`).getByTestId('otwor-okno-1')).toHaveCount(0);
  }
  const zapis1 = await zapisz(page);
  const dom1 = obiekt(zapis1, 'dom-1');
  const okno = dom1?.walls.find((s) => s.side === 3)?.openings[0];
  expect(okno?.id).toBe('okno-1');
  // Środek okna (1200 mm) w 1650 mm od początku ściany 3, z dokładnością przyciągania i pikseli.
  expect(Math.abs((okno?.at ?? 0) + 600 - 1650)).toBeLessThanOrEqual(10 + 3 / skala);

  await wczytaj(page, JSON.stringify(zapis1));
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panel(page).getByRole('radio', { name: '„L”', exact: true })).toBeChecked();
  await expect(page.getByTestId('sciana-3').getByTestId('otwor-okno-1')).toBeVisible();
  const zapis2 = await zapisz(page);
  expect(obiekt(zapis2, 'dom-1')?.outline).toEqual(dom1?.outline);
  expect(obiekt(zapis2, 'dom-1')?.walls).toEqual(dom1?.walls);
});
