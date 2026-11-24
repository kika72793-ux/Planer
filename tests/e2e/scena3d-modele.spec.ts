import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E3-02 — modele proceduralne: kryteria „Gotowe, gdy” w przeglądarce (desktop i telefon).
 * Oczekiwane prostopadłościany to ręcznie policzone obwiednie z `modele-3d.oczekiwane.json`
 * (mm, układ działki) przeliczone na układ sceny (x, h, −y) względem środka działki.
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
const TEKST_WZORCA = readFileSync(new URL('modele-3d.planer.json', KATALOG), 'utf8');
const OCZEKIWANE = (
  JSON.parse(readFileSync(new URL('modele-3d.oczekiwane.json', KATALOG), 'utf8')) as {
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

async function wczytajWzorzec(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'modele-3d.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(TEKST_WZORCA),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  // Kawałek sceny ładuje się leniwie — hak pojawia się dopiero po zamontowaniu sceny.
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena !== undefined,
  );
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

const ostatniaKlatka = (page: Page) => hak(page, (h) => h.klatki[h.klatki.length - 1] as Klatka);

async function zaznacz(page: Page, id: string) {
  await page.locator(`[aria-label="Obiekty"] [data-obiekt-id="${id}"]`).click();
  await expect(panelObiektu(page)).toBeVisible();
  await expect(panelObiektu(page)).toHaveAttribute('data-obiekt-id', id);
}

/** „7,20 m” → 7.2 (metry). */
const metry = (tekst: string) => Number(tekst.replace(/\s*m$/, '').replace(',', '.'));
const wysokoscCalkowitaZPanelu = async (page: Page) =>
  metry(await panelObiektu(page).getByLabel('Wysokość całkowita', { exact: true }).inputValue());

/**
 * W jednym zadaniu przeglądarki: wpisanie wartości w pole panelu i Enter (zdarzenia synchroniczne),
 * potem znacznik `requestAnimationFrame`; zwraca pierwszą klatkę sceny o czasie ≥ znacznik
 * (procedura „ta sama klatka” z ADR-021).
 */
async function pierwszaKlatkaPoWpisaniu(page: Page, etykieta: string, tekst: string) {
  return page.evaluate(
    async ({ etykieta: e, tekst: t }) => {
      const sc = () => (window as never as { __scena: { klatki: Klatka[] } }).__scena;
      const panel = ma(document.querySelector('[data-testid="panel-obiektu"]'));
      const opis = [...panel.querySelectorAll('label')].find((l) => l.textContent?.trim() === e);
      const pole = document.getElementById(opis?.htmlFor ?? '') as HTMLInputElement | null;
      if (!pole) throw new Error(`brak pola „${e}”`);
      const ustaw = ma(Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set);
      pole.focus();
      ustaw.call(pole, t);
      pole.dispatchEvent(new Event('input', { bubbles: true }));
      pole.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      const znacznik = await new Promise<number>((r) => requestAnimationFrame(r));
      for (let i = 0; i < 60; i++) {
        const k = sc().klatki.find((x) => x.czas >= znacznik);
        if (k) return { klatka: k, znacznik };
        await new Promise<number>((r) => requestAnimationFrame(r));
      }
      return null;

      function ma<T>(v: T | null | undefined): T {
        if (v === null || v === undefined) throw new Error('brak wartości');
        return v;
      }
    },
    { etykieta, tekst },
  );
}

test('wzorzec modele-3d: prostopadłościany wszystkich obiektów = ręcznie policzone obwiednie (1 mm)', async ({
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

test('ta sama klatka: zmiana „Wysokość ścian” w panelu jest widoczna w pierwszej klatce po operacji', async ({
  page,
}) => {
  await wczytajWzorzec(page);
  const srodek = await hak(page, (h) => h.srodek);
  await zaznacz(page, 'dom-1');
  await expect(panelObiektu(page).getByLabel('Wysokość ścian', { exact: true })).toHaveValue(
    '3,00 m',
  );

  const bazowa = ma(OCZEKIWANE['dom-1']);
  // Ściany 3,5 m: okap 3500 − 600 = 2900, kalenica 3500 + 4000, całkowita 7700 mm; rzut bez zmian.
  const po = naScene({ min: bazowa.min, max: [bazowa.max[0], bazowa.max[1], 7700] }, srodek);
  const wynik = await pierwszaKlatkaPoWpisaniu(page, 'Wysokość ścian', '3,5');
  expect(wynik, 'brak klatki po zmianie wysokości').not.toBeNull();
  zgodne('dom-1', ma(wynik).klatka.obiekty['dom-1'], po);
  expect(ma(wynik).klatka.czas - ma(wynik).znacznik).toBeLessThan(100);
  // Pozostałe obiekty bez zmian w tej samej klatce.
  for (const id of IDENTYFIKATORY.filter((x) => x !== 'dom-1'))
    zgodne(id, ma(wynik).klatka.obiekty[id], naScene(ma(OCZEKIWANE[id]), srodek));
  expect(await wysokoscCalkowitaZPanelu(page)).toBeCloseTo(7.7, 5);
});

test('okno w panelu nie zmienia obwiedni; typ dachu zmienia wysokość wg „Wysokość całkowita”', async ({
  page,
}) => {
  await wczytajWzorzec(page);
  const srodek = await hak(page, (h) => h.srodek);
  const przed = naScene(ma(OCZEKIWANE['dom-1']), srodek);
  await zaznacz(page, 'dom-1');

  // Dodanie okna: nowy wiersz otworu i nowa klatka, ta sama obwiednia.
  const wiersze = page.locator('[data-testid^="otwor-"]');
  const liczba = await wiersze.count();
  const czasPrzed = (await ostatniaKlatka(page)).czas;
  await panelObiektu(page)
    .getByRole('button', { name: 'Dodaj okno — ściana wschodnia', exact: true })
    .click();
  await expect(wiersze).toHaveCount(liczba + 1);
  await expect
    .poll(async () => (await ostatniaKlatka(page)).czas, { message: 'brak klatki po dodaniu okna' })
    .toBeGreaterThan(czasPrzed);
  zgodne('dom-1', (await ostatniaKlatka(page)).obiekty['dom-1'], przed);

  // Dach płaski: całkowita = ściany + pokrycie 200 mm = 3,20 m, okap = ściany.
  await panelObiektu(page).getByLabel('Typ dachu').selectOption('flat');
  await expect(panelObiektu(page).getByLabel('Typ dachu')).toHaveValue('flat');
  await expect.poll(() => wysokoscCalkowitaZPanelu(page)).toBeCloseTo(3.2, 5);
  const plaski = { min: przed.min, max: [przed.max[0], 3.2, przed.max[2]] as Vec3 };
  await expect
    .poll(async () => (await ostatniaKlatka(page)).obiekty['dom-1']?.max[1])
    .toBeCloseTo(3.2, 3);
  zgodne('dom-1', (await ostatniaKlatka(page)).obiekty['dom-1'], plaski);
  expect(Math.abs(plaski.max[1] - (await wysokoscCalkowitaZPanelu(page)))).toBeLessThan(MM);

  // Z powrotem dwuspadowy: wysokość całkowita z panelu (do 1 cm) = góra prostopadłościanu.
  await panelObiektu(page).getByLabel('Typ dachu').selectOption('gable');
  await expect.poll(() => wysokoscCalkowitaZPanelu(page)).toBeCloseTo(7.2, 5);
  await expect
    .poll(async () => (await ostatniaKlatka(page)).obiekty['dom-1']?.max[1])
    .toBeCloseTo(7.2, 3);
  const gora = ma((await ostatniaKlatka(page)).obiekty['dom-1']).max[1];
  expect(Math.abs(gora - (await wysokoscCalkowitaZPanelu(page)))).toBeLessThan(0.005 + 1e-6);
});
