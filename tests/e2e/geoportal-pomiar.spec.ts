import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E11-05b: pomiar na zdjęciu (długość, pole), przyciąganie do narożników, porównanie z bokiem granicy,
 * „Zapisz jako wymiar”, Esc/Backspace, „Przesuń widok”. Dane z fikstur (/api/gis), bez prawdziwych hostów.
 */

const KAFEL = readFileSync('tests/fikstury/gis/kafel-a.jpg');
const DZIALKA = {
  ok: true,
  dzialka: {
    teryt: '146501_8.0101.12',
    geometriaWkt:
      'POLYGON((500000 400000,500020 400000,500020 400030,500000 400030,500000 400000))',
    srid: 2180,
    numer: '12',
    obreb: '0101',
    gmina: 'Przykładowa',
    powiat: 'przykładowy',
    wojewodztwo: 'mazowieckie',
  },
};

async function podlacz(page: Page) {
  await page.route('**/api/uldk**', (r) => r.fulfill({ json: DZIALKA }));
  await page.route('**/api/gis**', (r) => {
    const q = new URL(r.request().url()).searchParams;
    if (q.get('usluga') === 'orto') return r.fulfill({ contentType: 'image/jpeg', body: KAFEL });
    const e0 = Math.round(Number(q.get('e0')) * 1000);
    const n0 = Math.round(Number(q.get('n0')) * 1000);
    const krok = Math.round(Number(q.get('krok')) * 1000);
    const [k, w] = [Number(q.get('kolumny')), Number(q.get('wiersze'))];
    const h: number[] = [];
    for (let j = 0; j < w; j++) {
      for (let i = 0; i < k; i++) h.push(150_000 + (e0 + i * krok - 500_000_000) / 10);
    }
    return r.fulfill({
      json: {
        ok: true,
        siatka: {
          e0Mm: e0,
          n0Mm: n0,
          krokMm: krok,
          kolumny: k,
          wiersze: w,
          h,
          uklad: 'PL-EVRF2007-NH',
        },
      },
    });
  });
}

async function zapiszTekst(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}

const panel = (page: Page) => page.getByRole('region', { name: 'Zdjęcie i teren z geoportalu' });
const opis = (page: Page) => page.getByTestId('pomiar-opis');

async function przygotuj(page: Page) {
  await podlacz(page);
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const pole = page.getByLabel('Identyfikator działki');
  await pole.focus();
  await pole.fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await page.getByRole('button', { name: 'Importuj granicę' }).click();
  await expect(page.getByText('Granica zaimportowana')).toBeVisible();
  await panel(page).scrollIntoViewIfNeeded();
  await panel(page).getByRole('button', { name: 'Pobierz zdjęcie i teren' }).click();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
}

/** Narożniki granicy (ścieżka „dzialka” w układzie rzutu) w współrzędnych strony; rzut musi być widoczny. */
async function naroza(page: Page): Promise<[number, number][]> {
  const rzut = page.getByTestId('rzut');
  await rzut.scrollIntoViewIfNeeded();
  const ramka = await rzut.boundingBox();
  const d = (await page.getByTestId('dzialka').getAttribute('d')) ?? '';
  const liczby = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const pary: [number, number][] = [];
  for (let i = 0; i + 1 < liczby.length; i += 2) {
    pary.push([
      (ramka?.x ?? 0) + (liczby[i] as number),
      (ramka?.y ?? 0) + (liczby[i + 1] as number),
    ]);
  }
  return pary.slice(0, 4);
}

async function klik(page: Page, p: [number, number], dotyk: boolean) {
  if (dotyk) await page.touchscreen.tap(p[0], p[1]);
  else await page.mouse.click(p[0], p[1]);
}

/** Kliknięcia w narożniki o podanych numerach (pozycje liczone tuż przed każdym kliknięciem). */
async function wskaz(page: Page, numery: number[], dotyk: boolean, przesun = 0) {
  for (const n of numery) {
    const p = (await naroza(page))[n] as [number, number];
    await klik(page, [p[0] + przesun, p[1] + przesun], dotyk);
  }
}

const liczbaZOpisu = async (page: Page, wzor: RegExp): Promise<number> => {
  const t = (await opis(page).innerText()).replace(/\u00a0/g, ' ');
  const m = wzor.exec(t);
  if (!m) throw new Error(`Brak liczby w opisie: ${t}`);
  return Number((m[1] as string).replace(/\s/g, '').replace(',', '.'));
};

test('bok działki: bez przyciągania ±1 % względem ULDK, z przyciąganiem dokładnie 20,00 m i porównaniem', async ({
  page,
  isMobile,
}) => {
  await przygotuj(page);
  await panel(page).getByRole('button', { name: 'Zmierz długość' }).click();
  await panel(page).getByLabel('Przyciągaj do narożników granicy').uncheck();
  // kliknięcie „obok” narożnika o 2 px: bez przyciągania wynik ma tylko błąd rzędu pikseli
  await wskaz(page, [0, 1], isMobile, 2);
  await expect(page.getByTestId('pomiar-punkt')).toHaveCount(2);
  await expect
    .poll(async () => Math.abs((await liczbaZOpisu(page, /Długość: ([\d\s]+,\d+) m/)) - 20) / 20)
    .toBeLessThan(0.01);

  // z przyciąganiem (kliknięcie w promieniu 12 px od narożnika) — dokładnie długość boku
  await panel(page).getByRole('button', { name: 'Cofnij punkt' }).click();
  await panel(page).getByRole('button', { name: 'Cofnij punkt' }).click();
  await panel(page).getByLabel('Przyciągaj do narożników granicy').check();
  await wskaz(page, [0, 1], isMobile, 4);
  await expect(opis(page)).toContainText('Długość: 20,00 m');
  await expect(opis(page)).toContainText('PL-1992');
});

test('pole działki przez obejście narożników: ±1 % bez przyciągania, 600,00 m² z przyciąganiem', async ({
  page,
  isMobile,
}) => {
  await przygotuj(page);
  await panel(page).getByRole('button', { name: 'Zmierz pole' }).click();
  await panel(page).getByLabel('Przyciągaj do narożników granicy').uncheck();
  await wskaz(page, [0, 1, 2, 3], isMobile, 1);
  await expect(page.getByTestId('pomiar-punkt')).toHaveCount(4);
  await expect
    .poll(async () => Math.abs((await liczbaZOpisu(page, /Pole: ([\d\s]+,\d+) m²/)) - 600) / 600)
    .toBeLessThan(0.01);
  await panel(page).getByRole('button', { name: 'Zakończ pomiar' }).click();

  await panel(page).getByRole('button', { name: 'Zmierz pole' }).click();
  await wskaz(page, [0, 1, 2, 3], isMobile, 3);
  await expect(opis(page)).toContainText('Pole: 600,00 m²');
});

test('„Zapisz jako wymiar”: jedna operacja i jedno Cofnij; plik bajt w bajt przed i po pomiarze', async ({
  page,
  isMobile,
}) => {
  await przygotuj(page);
  const przed = await zapiszTekst(page);
  await panel(page).getByRole('button', { name: 'Zmierz długość' }).click();
  await wskaz(page, [0, 1], isMobile, 3);
  await expect(opis(page)).toContainText('Długość: 20,00 m');
  // samo mierzenie nie dotyka projektu: plik bez zapisu wymiaru jest bajt w bajt ten sam
  expect(await zapiszTekst(page)).toBe(przed);
  await expect(page.getByRole('region', { name: 'Wymiary' }).getByText(/^wymiar-1/)).toHaveCount(0);

  await panel(page).getByRole('button', { name: 'Zapisz jako wymiar' }).click();
  const wymiary = page.getByRole('region', { name: 'Wymiary' });
  await wymiary.scrollIntoViewIfNeeded();
  await expect(wymiary.getByText(/wymiar-1/)).toBeVisible();
  expect(await zapiszTekst(page)).not.toBe(przed);

  // jedno Cofnij = stan sprzed pomiaru (plik bajt w bajt), granica z importu zostaje
  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  await expect(wymiary.getByText(/wymiar-1/)).toHaveCount(0);
  expect(await zapiszTekst(page)).toBe(przed);
  await expect(page.getByTestId('pole-dzialki')).toContainText('600,00 m²');
});

test('Backspace cofa punkt, Esc kończy pomiar (punkty się nie dodają), drugi Esc zamyka narzędzie', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'klawiatura — komputer');
  await przygotuj(page);
  await panel(page).getByRole('button', { name: 'Zmierz pole' }).click();
  await wskaz(page, [0, 1, 2], false, 3);
  await expect(page.getByTestId('pomiar-punkt')).toHaveCount(3);
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('pomiar-punkt')).toHaveCount(2);
  await wskaz(page, [2], false, 3);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pomiar')).toHaveAttribute('data-zakonczony', 'true');
  await wskaz(page, [3], false, 3);
  await expect(page.getByTestId('pomiar-punkt')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('pomiar')).toHaveCount(0);
  // pomiar nie dotknął projektu: granica z importu zostaje
  await expect(page.getByTestId('pole-dzialki')).toContainText('600,00 m²');
});

test('„Przesuń widok” oddaje wskaźnik rzutowi; „Dodaj punkty” — z powrotem pomiarowi', async ({
  page,
  isMobile,
}) => {
  await przygotuj(page);
  await panel(page).getByRole('button', { name: 'Zmierz długość' }).click();
  await wskaz(page, [0], isMobile, 3);
  await expect(page.getByTestId('pomiar-punkt')).toHaveCount(1);

  const przesun = panel(page).getByRole('button', { name: 'Przesuń widok' });
  await przesun.click();
  await expect(przesun).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pomiar-tlo')).toHaveCSS('pointer-events', 'none');
  await wskaz(page, [1], isMobile, 3);
  await expect(page.getByTestId('pomiar-punkt')).toHaveCount(1);

  await przesun.click();
  await expect(przesun).toHaveAttribute('aria-pressed', 'false');
  await wskaz(page, [1], isMobile, 3);
  await expect(page.getByTestId('pomiar-punkt')).toHaveCount(2);
});

test('telefon: cele dotyku sekcji pomiaru ≥ 44 px (w tym „Zakończ pomiar”)', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await page.setViewportSize({ width: 360, height: 740 });
  await przygotuj(page);
  await panel(page).getByRole('button', { name: 'Zmierz długość' }).click();
  const sekcja = page.getByTestId('pomiar-panel');
  for (const p of await sekcja.locator('button, label:has(input)').all()) {
    if (!(await p.isVisible())) continue;
    await p.scrollIntoViewIfNeeded();
    const b = await p.boundingBox();
    expect(b?.height ?? 0, await p.innerText().catch(() => '')).toBeGreaterThanOrEqual(44);
  }
  await expect(sekcja.getByRole('button', { name: 'Zakończ pomiar' })).toBeVisible();
  const szerokosc = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(szerokosc[0]).toBeLessThanOrEqual(szerokosc[1] ?? 0);
});
