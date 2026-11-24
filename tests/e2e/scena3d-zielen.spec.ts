import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E3-03 (ADR-023) — zieleń, samochody, nawierzchnie i instalacje w scenie 3D: kryterium „każdy typ
 * obiektu ma reprezentację 3D” w przeglądarce (desktop i telefon). Oczekiwane prostopadłościany
 * to ręcznie policzone obwiednie z `zielen-i-samochody.oczekiwane.json` (mm, układ działki)
 * przeliczone na układ sceny (x, h, −y) względem środka działki.
 */

type Vec3 = [number, number, number];
interface Pudlo {
  min: Vec3;
  max: Vec3;
}
interface Klatka {
  numer: number;
  czas: number;
  obiekty: Record<string, Pudlo>;
}
interface Haki {
  klatki: Klatka[];
  srodek: [number, number];
  rysowania: number;
}

const hak = <T>(page: Page, f: (h: Haki) => T) =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

const KATALOG = new URL('../wzorcowe/', import.meta.url);
const TEKST_WZORCA = readFileSync(new URL('zielen-i-samochody.planer.json', KATALOG), 'utf8');
const OCZEKIWANE = (
  JSON.parse(readFileSync(new URL('zielen-i-samochody.oczekiwane.json', KATALOG), 'utf8')) as {
    obwiednie3dMm: Record<string, { min: Vec3; max: Vec3 }>;
  }
).obwiednie3dMm;
const IDENTYFIKATORY = Object.keys(OCZEKIWANE);
/** Dokładność z kryterium: 1 mm (w metrach sceny). */
const MM = 0.001;

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const panelObiektu = (page: Page) => page.getByTestId('panel-obiektu');

function ma<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('brak wartości w teście');
  return v;
}

/** Obwiednia 3D w mm (działka: x, y, h) → prostopadłościan sceny w metrach względem `srodek`. */
function naScene(o: { min: Vec3; max: Vec3 }, srodek: [number, number]): Pudlo {
  const m = (v: number) => v / 1000;
  return {
    min: [m(o.min[0] - srodek[0]), m(o.min[2]), -m(o.max[1] - srodek[1])],
    max: [m(o.max[0] - srodek[0]), m(o.max[2]), -m(o.min[1] - srodek[1])],
  };
}

function zgodne(id: string, a: Pudlo | undefined, b: Pudlo, tolerancja = MM) {
  expect(a, `brak prostopadłościanu ${id}`).toBeDefined();
  for (const k of ['min', 'max'] as const)
    for (let i = 0; i < 3; i++) {
      const wynik = ma(ma(a)[k][i]);
      const oczekiwana = ma(b[k][i]);
      expect(
        Math.abs(wynik - oczekiwana),
        `${id} ${k}[${i}]: ${wynik} ≠ ${oczekiwana}`,
      ).toBeLessThanOrEqual(tolerancja);
    }
}

const ostatniaKlatka = (page: Page) => hak(page, (h) => h.klatki[h.klatki.length - 1] as Klatka);

async function czekajNaScene(page: Page) {
  // Kawałek sceny ładuje się leniwie — hak pojawia się dopiero po zamontowaniu sceny.
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena !== undefined,
  );
}

async function wczytajWzorzec(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'zielen-i-samochody.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(TEKST_WZORCA),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await czekajNaScene(page);
  await expect
    .poll(
      () =>
        hak(page, (h) => {
          const k = h.klatki[h.klatki.length - 1];
          return k ? Object.keys(k.obiekty).length : 0;
        }),
      { message: 'scena nie narysowała wszystkich obiektów wzorca' },
    )
    .toBe(IDENTYFIKATORY.length);
}

async function zaznacz(page: Page, id: string) {
  await page.locator(`[aria-label="Obiekty"] [data-obiekt-id="${id}"]`).click();
  await expect(panelObiektu(page)).toBeVisible();
  await expect(panelObiektu(page)).toHaveAttribute('data-obiekt-id', id);
}

/**
 * W jednym zadaniu przeglądarki: wpisanie wartości w pole panelu (`input` + Enter) albo wybór
 * pozycji listy (`select`, zdarzenie `change`), potem znacznik `requestAnimationFrame`; zwraca
 * pierwszą klatkę sceny o czasie ≥ znacznik (procedura „ta sama klatka” z ADR-021) i `opoznienie` (dokładnie 1 = pierwsza klatka po operacji) —
 * o ile numerów klatek wyprzedza ostatnią klatkę sprzed operacji. Limit w klatkach, nie w ms: czas
 * klatki na programowym GL zależy od obciążenia maszyny (166 ms przy 4 procesach), liczba klatek nie.
 */
async function pierwszaKlatkaPoZmianie(page: Page, etykieta: string, wartosc: string) {
  return page.evaluate(
    async ({ etykieta: e, wartosc: t }) => {
      const sc = () => (window as never as { __scena: { klatki: Klatka[] } }).__scena;
      const panel = ma(document.querySelector('[data-testid="panel-obiektu"]'));
      const opis = [...panel.querySelectorAll('label')].find((l) => l.textContent?.trim() === e);
      const pole = document.getElementById(opis?.htmlFor ?? '') as
        HTMLInputElement | HTMLSelectElement | null;
      if (!pole) throw new Error(`brak pola „${e}”`);
      if (pole instanceof HTMLSelectElement) {
        const ustaw = ma(
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set,
        );
        ustaw.call(pole, t);
        pole.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        const ustaw = ma(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set);
        pole.focus();
        ustaw.call(pole, t);
        pole.dispatchEvent(new Event('input', { bubbles: true }));
        pole.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        );
      }
      const numerPrzed = sc().klatki.at(-1)?.numer ?? 0;
      const znacznik = await new Promise<number>((r) => requestAnimationFrame(r));
      for (let i = 0; i < 60; i++) {
        const k = sc().klatki.find((x) => x.czas >= znacznik);
        if (k) return { klatka: k, znacznik, opoznienie: k.numer - numerPrzed };
        await new Promise<number>((r) => requestAnimationFrame(r));
      }
      return null;

      function ma<T>(v: T | null | undefined): T {
        if (v === null || v === undefined) throw new Error('brak wartości');
        return v;
      }
    },
    { etykieta, wartosc },
  );
}

test('wzorzec zielen-i-samochody: prostopadłościany wszystkich obiektów = ręcznie policzone obwiednie (1 mm)', async ({
  page,
}) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await wczytajWzorzec(page);
  const srodek = await hak(page, (h) => h.srodek);
  expect(srodek).toEqual([20000, 25000]);
  const klatka = await ostatniaKlatka(page);
  expect(Object.keys(klatka.obiekty).sort()).toEqual([...IDENTYFIKATORY].sort());
  for (const id of IDENTYFIKATORY)
    zgodne(id, klatka.obiekty[id], naScene(ma(OCZEKIWANE[id]), srodek));
  expect(bledy).toEqual([]);
});

test('budżet: wywołania rysowania ≤ 2 × (obiekty + 4)', async ({ page }) => {
  await wczytajWzorzec(page);
  await expect
    .poll(() => hak(page, (h) => h.rysowania), { message: 'liczba wywołań rysowania' })
    .toBeGreaterThan(0);
  const rysowania = await hak(page, (h) => h.rysowania);
  expect(rysowania, `rysowania: ${rysowania}`).toBeLessThanOrEqual(2 * (IDENTYFIKATORY.length + 4));
});

test('ta sama klatka: średnica korony, wysokość i rodzaj drzewa w panelu zmieniają prostopadłościan w pierwszej klatce po operacji', async ({
  page,
}) => {
  await wczytajWzorzec(page);
  const srodek = await hak(page, (h) => h.srodek);
  const bazowa = ma(OCZEKIWANE['drzewo-1']); // liściaste, ø 4 m, wys. 6 m, pos [5000, 5000]
  await zaznacz(page, 'drzewo-1');
  await expect(panelObiektu(page).getByLabel('Średnica korony', { exact: true })).toHaveValue(
    '4,00 m',
  );

  const innePoZmianie = (klatka: Klatka) => {
    for (const id of IDENTYFIKATORY.filter((x) => x !== 'drzewo-1'))
      zgodne(id, klatka.obiekty[id], naScene(ma(OCZEKIWANE[id]), srodek));
  };

  // Średnica 5 m: środek korony (7000, 7000) bez zmian — panel wysyła batch [resize, move]
  // (poprawka po recenzji E3-03), więc korona rośnie o 0,5 m na każdą stronę.
  const korona = await pierwszaKlatkaPoZmianie(page, 'Średnica korony', '5');
  expect(korona, 'brak klatki po zmianie średnicy').not.toBeNull();
  zgodne(
    'drzewo-1',
    ma(korona).klatka.obiekty['drzewo-1'],
    naScene({ min: [4500, 4500, bazowa.min[2]], max: [9500, 9500, 6000] }, srodek),
  );
  expect(ma(korona).opoznienie, 'klatek od operacji do klatki ze zmianą').toBe(1);
  innePoZmianie(ma(korona).klatka);

  // Wysokość 8 m: pion [0, 8000], rzut bez zmian.
  const wysokosc = await pierwszaKlatkaPoZmianie(page, 'Wysokość', '8');
  expect(wysokosc, 'brak klatki po zmianie wysokości').not.toBeNull();
  const poWysokosci = naScene(
    { min: [4500, 4500, bazowa.min[2]], max: [9500, 9500, 8000] },
    srodek,
  );
  zgodne('drzewo-1', ma(wysokosc).klatka.obiekty['drzewo-1'], poWysokosci);
  expect(ma(wysokosc).opoznienie, 'klatek od operacji do klatki ze zmianą').toBe(1);
  innePoZmianie(ma(wysokosc).klatka);

  // Rodzaj iglaste: stożek zamiast elipsoidy — obwiednia (korona w rzucie, pion do wysokości)
  // bez zmian, a klatka po operacji istnieje i ma ten sam prostopadłościan.
  const rodzaj = await pierwszaKlatkaPoZmianie(page, 'Rodzaj', 'conifer');
  expect(rodzaj, 'brak klatki po zmianie rodzaju').not.toBeNull();
  zgodne('drzewo-1', ma(rodzaj).klatka.obiekty['drzewo-1'], poWysokosci);
  expect(ma(rodzaj).opoznienie, 'klatek od operacji do klatki ze zmianą').toBe(1);
  innePoZmianie(ma(rodzaj).klatka);
  await expect(panelObiektu(page).getByLabel('Rodzaj', { exact: true })).toHaveValue('conifer');
});

test('ta sama klatka: wysokość krzewu w panelu', async ({ page }) => {
  await wczytajWzorzec(page);
  const srodek = await hak(page, (h) => h.srodek);
  const bazowa = ma(OCZEKIWANE['krzew-1']);
  await zaznacz(page, 'krzew-1');
  const wynik = await pierwszaKlatkaPoZmianie(page, 'Wysokość', '2');
  expect(wynik, 'brak klatki po zmianie wysokości krzewu').not.toBeNull();
  zgodne(
    'krzew-1',
    ma(wynik).klatka.obiekty['krzew-1'],
    naScene({ min: bazowa.min, max: [bazowa.max[0], bazowa.max[1], 2000] }, srodek),
  );
  expect(ma(wynik).opoznienie, 'klatek od operacji do klatki ze zmianą').toBe(1);
});

/** Paleta → [id nowego obiektu w demo, nazwa w palecie]. */
const TYPY_Z_PALETY: [string, string][] = [
  ['dom-2', 'dom'],
  ['garaz-1', 'garaż'],
  ['gospodarczy-1', 'budynek gospodarczy'],
  ['wiata-1', 'wiata'],
  ['altana-1', 'altana'],
  ['taras-1', 'taras'],
  ['podjazd-1', 'podjazd'],
  ['postoj-1', 'miejsce postojowe'],
  ['szambo-1', 'szambo'],
  ['studnia-1', 'studnia'],
  ['drzewo-1', 'drzewo'],
  ['krzew-1', 'krzew'],
  ['ogrodzenie-1', 'ogrodzenie'],
];

test('widok 2D + 3D: każdy typ z palety pojawia się w scenie 3D (nowy obiekt w __scena)', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'widok 2D + 3D z definicji nie istnieje poniżej 1024 px (telefon)');
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await przycisk(page, '2D + 3D').click();
  await czekajNaScene(page);
  await expect(page.locator('section[aria-label="Rzut 2D"]')).toBeVisible();
  await expect(page.getByTestId('scena-3d')).toBeVisible();

  const wymiary = async (id: string) => {
    const p = ma((await ostatniaKlatka(page)).obiekty[id]);
    return { x: p.max[0] - p.min[0], z: p.max[2] - p.min[2], h: p.max[1] - p.min[1] };
  };
  const obecne = new Set(['dom-1']);
  for (const [id, nazwa] of TYPY_Z_PALETY) {
    await page.getByRole('button', { name: `Dodaj: ${nazwa}` }).click();
    await expect(
      page.locator(`[data-testid="obiekt"][data-id="${id}"]`),
      `${id} w rzucie 2D`,
    ).toHaveCount(1);
    obecne.add(id);
    await expect
      .poll(async () => Object.keys((await ostatniaKlatka(page)).obiekty).sort(), {
        message: `${id} nie pojawił się w scenie`,
      })
      .toEqual([...obecne].sort());
    const pudlo = ma((await ostatniaKlatka(page)).obiekty[id]);
    for (const k of ['min', 'max'] as const)
      for (const v of pudlo[k]) expect(Number.isFinite(v), `${id}: ${v}`).toBe(true);
    expect(pudlo.max[1], `${id}: pion`).toBeGreaterThan(pudlo.min[1]);
  }

  // Wymiary z palety: drzewo ø 4 m, wys. 6 m; krzew ø 1,5 m, wys. 1,5 m; studnia ø 1 m, domyślnie wiercona (obudowa głowicy 0,3 m).
  const ep = 0.0011;
  const drzewo = await wymiary('drzewo-1');
  expect([drzewo.x, drzewo.z, drzewo.h].map((v) => Math.round(v * 1000))).toEqual([
    4000, 4000, 6000,
  ]);
  const krzew = await wymiary('krzew-1');
  expect([krzew.x, krzew.z, krzew.h].map((v) => Math.round(v * 1000))).toEqual([1500, 1500, 1500]);
  const studnia = await wymiary('studnia-1');
  expect(Math.abs(studnia.x - 1)).toBeLessThan(ep);
  expect(Math.abs(studnia.h - 0.3)).toBeLessThan(ep);
  // Miejsce postojowe 2,5 × 5 m z autem: płyta 70 mm + auto 1500 mm.
  const postoj = await wymiary('postoj-1');
  expect(Math.abs(postoj.h - 1.57)).toBeLessThan(ep);

  const rysowania = await hak(page, (h) => h.rysowania);
  expect(rysowania).toBeLessThanOrEqual(2 * (obecne.size + 4));
  expect(bledy).toEqual([]);
});
