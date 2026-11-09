import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E15-01e — meble w 3D (wzorzec `meble-3d`, ADR-040): jedna scalona siatka mebli na dom. Sprawdzamy w haku
 * `__scena.meble`: liczbę mebli, obwiednie względem ręcznie policzonych (±1 mm; także 4500, odbicie, 30°),
 * koszt rysowania (dom z meblami = +1 wywołanie i +1 w przebiegu cieni względem domu bez mebli), „Pokaż do”
 * (meble piętra znikają) oraz wyłącznik `PoziomJakosci.meble` (poziom 4 — bez siatki).
 */

const WZORZEC = readFileSync(new URL('../wzorcowe/meble-3d.planer.json', import.meta.url), 'utf8');
const OCZEKIWANE = JSON.parse(
  readFileSync(new URL('../wzorcowe/meble-3d.oczekiwane.json', import.meta.url), 'utf8'),
) as { obwiednie: Record<string, { min: number[]; max: number[] }> };

interface MebleDomu {
  liczba: number;
  trojkaty: number;
  obwiednie: Record<string, { min: number[]; max: number[] }>;
}
interface Hak {
  klatki: { numer: number }[];
  srodek: [number, number];
  rysowania: number;
  meble: Record<string, MebleDomu>;
  jakosc: { poziom: number };
  spacer: { pozycja: [number, number] } | null;
  ustawPoziom(n: number): void;
}
type OknoZHakiem = { __scena?: Hak };

const hak = <T>(page: Page, f: (h: Hak) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

async function wczytaj(page: Page, projekt = WZORZEC, nawiguj = true) {
  if (nawiguj) {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
  }
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'meble.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(projekt),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function wejdzW3d(page: Page) {
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as OknoZHakiem).__scena !== undefined);
}

/**
 * Wywołania rysowania: `zwykla` — klatka orbity bez odświeżania statycznej mapy cieni, `zCieniami` — największa
 * liczba w klatkach po zmianie poziomu jakości (zmiana poziomu odświeża cienie; próbkowanie co klatkę animacji).
 */
async function rysowania(page: Page): Promise<{ zwykla: number; zCieniami: number }> {
  await hak(page, (h) => h.ustawPoziom(3));
  await expect.poll(() => hak(page, (h) => h.jakosc.poziom)).toBe(3);
  const zCieniami = (await page.evaluate(
    `new Promise((rozwiaz) => {
      const h = window.__scena;
      const wartosci = [];
      let n = 0;
      h.ustawPoziom(2);
      const krok = () => {
        wartosci.push(h.rysowania);
        if (++n < 40) requestAnimationFrame(krok);
        else rozwiaz(Math.max(...wartosci));
      };
      requestAnimationFrame(krok);
    })`,
  )) as number;
  await expect.poll(() => hak(page, (h) => h.jakosc.poziom)).toBe(2);
  const scena = (await page.getByTestId('scena-3d').boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  await page.mouse.move(scena.x + scena.width / 2, scena.y + scena.height / 2);
  for (const krok of [40, -40, 40]) {
    const przed = await hak(page, (h) => h.klatki.at(-1)?.numer ?? 0);
    await page.mouse.wheel(0, krok);
    await expect.poll(() => hak(page, (h) => h.klatki.at(-1)?.numer ?? 0)).toBeGreaterThan(przed);
  }
  return { zwykla: await hak(page, (h) => h.rysowania), zCieniami };
}

const bezMebli = (): string => {
  const p = JSON.parse(WZORZEC) as {
    objects: { floors?: { furniture: unknown[] }[] }[];
  };
  for (const o of p.objects) for (const f of o.floors ?? []) f.furniture = [];
  return JSON.stringify(p);
};

/** Scena (m) → działka (mm): (x, h, −y) względem środka. */
const naMm = (v: number[], srodek: [number, number]): [number, number, number] => [
  (v[0] as number) * 1000 + srodek[0],
  -(v[2] as number) * 1000 + srodek[1],
  (v[1] as number) * 1000,
];

test('hak: 8 mebli wzorca, obwiednie zgodne ±1 mm z ręcznymi (4500, odbicie, 30°, 90°, 180°)', async ({
  page,
}) => {
  await wczytaj(page);
  await wejdzW3d(page);
  await expect.poll(() => hak(page, (h) => Object.keys(h.meble))).toEqual(['dom-1']);
  const { meble, srodek } = await hak(page, (h) => ({ meble: h.meble, srodek: h.srodek }));
  const dom = meble['dom-1'] as MebleDomu;
  expect(dom.liczba).toBe(8);
  expect(dom.trojkaty).toBeGreaterThan(8 * 12);
  expect(Object.keys(dom.obwiednie).sort()).toEqual(Object.keys(OCZEKIWANE.obwiednie).sort());
  for (const [id, o] of Object.entries(OCZEKIWANE.obwiednie)) {
    const a = naMm((dom.obwiednie[id] as { min: number[] }).min, srodek);
    const b = naMm((dom.obwiednie[id] as { max: number[] }).max, srodek);
    const min = [a[0], Math.min(a[1], b[1]), a[2]];
    const max = [b[0], Math.max(a[1], b[1]), b[2]];
    for (let k = 0; k < 3; k++) {
      expect(
        Math.abs((min[k] as number) - (o.min[k] as number)),
        `${id} min[${k}]`,
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs((max[k] as number) - (o.max[k] as number)),
        `${id} max[${k}]`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

test('koszt rysowania: dom z meblami = +1 wywołanie i +1 w przebiegu cieni względem domu bez mebli', async ({
  page,
}) => {
  await wczytaj(page, bezMebli());
  await wejdzW3d(page);
  expect(await hak(page, (h) => Object.keys(h.meble))).toEqual([]);
  const bez = await rysowania(page);

  await wczytaj(page, WZORZEC, false);
  await expect.poll(() => hak(page, (h) => Object.keys(h.meble))).toEqual(['dom-1']);
  const z = await rysowania(page);
  test.info().annotations.push({
    type: 'rysowania',
    description: `bez mebli ${JSON.stringify(bez)}, z meblami ${JSON.stringify(z)}`,
  });
  expect(z.zwykla - bez.zwykla, 'klatka bez przebiegu cieni').toBe(1);
  expect(z.zCieniami - bez.zCieniami, 'klatka z przebiegiem cieni (+1 siatka, +1 cienie)').toBe(2);
});

test('„Pokaż do: Parter” ukrywa meble piętra; „Wszystkie” je przywraca', async ({ page }) => {
  await wczytaj(page);
  await wejdzW3d(page);
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(8);
  await page.getByTestId('kondygnacje-pokaz-do').selectOption({ label: 'Parter' });
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(6);
  const ids = await hak(page, (h) => Object.keys(h.meble['dom-1']?.obwiednie ?? {}).sort());
  expect(ids).toEqual(['mebel-1', 'mebel-2', 'mebel-3', 'mebel-4', 'mebel-5', 'mebel-6']);
  await page.getByTestId('kondygnacje-pokaz-do').selectOption({ label: 'Wszystkie' });
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(8);
});

test('wyłącznik: poziom 4 (Oszczędna) nie rysuje mebli, poziom 2 je przywraca', async ({
  page,
}) => {
  await wczytaj(page);
  await wejdzW3d(page);
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(8);
  await hak(page, (h) => h.ustawPoziom(4));
  await expect.poll(() => hak(page, (h) => Object.keys(h.meble))).toEqual([]);
  await hak(page, (h) => h.ustawPoziom(2));
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(8);
});

test('projekt bez mebli: brak siatki mebli', async ({ page }) => {
  await wczytaj(page, bezMebli());
  await wejdzW3d(page);
  await expect.poll(() => hak(page, (h) => h.klatki.length)).toBeGreaterThan(0);
  expect(await hak(page, (h) => h.meble)).toEqual({});
});

test('spacer na piętrze: pieszy zatrzymuje się przed łóżkiem (≥ promień od obrysu), nie wchodzi w mebel', async ({
  page,
}) => {
  await wczytaj(page);
  await wejdzW3d(page);
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(8);
  await page.getByTestId('kondygnacje-pokaz-do').selectOption({ label: 'Piętro' });
  await page.getByRole('button', { name: 'Spacer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zakończ spacer' })).toBeVisible();
  const poz = () => hak(page, (h) => h.spacer?.pozycja ?? null);
  // Start (9650; 13900) patrzy w +x; łóżko 1000 × 2100 piętra zaczyna się na x = 10000 (obrys x 10000…11000, y 12900…15000).
  await expect.poll(poz).toEqual([9650, 13900]);
  await page.keyboard.down('KeyW');
  let ostatnia = 0;
  await expect
    .poll(async () => {
      const x = ((await poz()) ?? [0])[0] as number;
      const stoi = x > 9650 && x === ostatnia;
      ostatnia = x;
      return stoi;
    })
    .toBe(true);
  await page.waitForTimeout(800);
  await page.keyboard.up('KeyW');
  const [x, y] = (await poz()) as [number, number];
  expect(10000 - x, 'odległość od obrysu łóżka').toBeGreaterThanOrEqual(250 - 1);
  expect(10000 - x, 'zatrzymany tuż przed łóżkiem').toBeLessThanOrEqual(260);
  expect(y).toBeCloseTo(13900, 0);
});
