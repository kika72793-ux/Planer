import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E11-03b — teren 3D z NMT, posadowienie domu i spacer po terenie. Dane terenu to fikstura wstrzyknięta
 * przed startem (`window.__nmtTestowy`, blok jak w odpowiedzi `api/gis`; hak działa tylko w buildzie e2e):
 * płaszczyzna 150 m n.p.m. + 5 % na wschód + 3 % na północ. Wzorce wysokości liczone analitycznie, nie z kodu sceny.
 */

type Vec3 = [number, number, number];
interface Haki {
  klatki: unknown[];
  srodek: [number, number];
  kamera: { pozycja: Vec3; cel: Vec3 };
  spacer: { pozycja: [number, number] } | null;
  rysowania: number;
  jakosc: { poziom: number };
  terenNmt: {
    aktywny: boolean;
    bazaMm: number | null;
    trojkaty: number;
    podloza: { id: string; poziomMm: number }[];
    wysokosc(x: number, y: number): number | null;
  };
  ustawPoziom(p: number): void;
}
const hak = <T>(page: Page, f: (h: Haki) => T) =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

const ORIGIN: [number, number] = [500_000_000, 400_000_000];
/** Teren (mm n.p.m.) w punkcie działki. */
const plaszczyzna = (x: number, y: number) => 150_000 + 0.05 * x + 0.03 * y;

function blok() {
  const [kolumny, wiersze] = [62, 90];
  const h: number[] = [];
  for (let j = 0; j < wiersze; j++)
    for (let i = 0; i < kolumny; i++)
      h.push(Math.round(plaszczyzna(-20_000 + i * 1000, -20_000 + j * 1000)));
  return { e0Mm: ORIGIN[0] - 20_000, n0Mm: ORIGIN[1] - 20_000, krokMm: 1000, kolumny, wiersze, h };
}

/** Wzorzec demo z położeniem działki w układzie państwowym (potrzebnym do NMT). */
function plik(): string {
  const p = JSON.parse(
    readFileSync(new URL('../wzorcowe/demo-20x48.planer.json', import.meta.url), 'utf8'),
  ) as { site: Record<string, unknown> };
  p.site['origin2180'] = ORIGIN;
  return JSON.stringify(p);
}

async function otworz3D(page: Page, zNmt: boolean) {
  if (zNmt) {
    await page.addInitScript((b) => {
      (window as never as { __nmtTestowy: unknown }).__nmtTestowy = b;
    }, blok());
  }
  await page.goto('/');
  await expect(page.getByTestId('wybor-pliku')).toBeAttached();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'teren.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(plik()),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
}

test('bez danych NMT scena jest płaska jak dotąd, bez błędów', async ({ page }) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await otworz3D(page, false);
  const t = await hak(page, (h) => h.terenNmt);
  expect(t.aktywny).toBe(false);
  expect(t.trojkaty).toBe(0);
  expect(t.podloza).toEqual([]);
  expect(t.bazaMm).toBeNull();
  expect(bledy).toEqual([]);
});

test('teren z NMT: widoczny, dom na posadowieniu, kamera nad terenem, budżet rysowania', async ({
  page,
}) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  // Poziom stały (bez adaptacji w trakcie pomiaru): drugi z tabeli jakości.
  const plaska = await page.context().newPage();
  await otworz3D(plaska, false);
  await hak(plaska, (h) => h.ustawPoziom(1));
  await plaska.waitForFunction(
    () => (window as never as { __scena: Haki }).__scena.jakosc.poziom === 1,
  );
  await plaska.waitForTimeout(500);
  const bez = await hak(plaska, (h) => h.rysowania);
  await plaska.close();

  await otworz3D(page, true);
  await hak(page, (h) => h.ustawPoziom(1));
  await page.waitForFunction(
    () => (window as never as { __scena: Haki }).__scena.jakosc.poziom === 1,
  );
  await page.waitForTimeout(500);
  const t = await hak(page, (h) => h.terenNmt);
  expect(t.aktywny).toBe(true);
  expect(t.trojkaty).toBeGreaterThan(1000);
  expect(t.trojkaty).toBeLessThanOrEqual(16_000 * 1.5);
  // Teren w hakach = płaszczyzna ±1 mm (węzły zaokrąglone do mm).
  for (const [x, y] of [
    [1_000, 1_000],
    [10_400, 24_050],
    [20_000, 40_000],
  ] as const) {
    const w = await page.evaluate(
      ([a, b]) =>
        (window as never as { __scena: Haki }).__scena.terenNmt.wysokosc(a as number, b as number),
      [x, y],
    );
    expect(Math.abs((w as number) - plaszczyzna(x, y))).toBeLessThanOrEqual(1);
  }

  // Dom na rzędnej posadowienia: najwyższy teren pod obrysem [5400, 12000] + 10 × 10 m = narożnik NE.
  const baza = t.bazaMm as number;
  const posadowienie = t.podloza.find((p) => p.id === 'dom-1')?.poziomMm as number;
  expect(Math.abs(posadowienie - plaszczyzna(15_400, 22_000))).toBeLessThanOrEqual(1);
  const dom = await page.evaluate(() => {
    const k = (
      window as never as { __scena: { klatki: { obiekty: Record<string, { min: number[] }> }[] } }
    ).__scena.klatki;
    return k[k.length - 1]?.obiekty['dom-1']?.min[1];
  });
  expect(Math.abs((dom as number) * 1000 - (posadowienie - baza))).toBeLessThanOrEqual(1);

  // Kamera orbity nad terenem (z zapasem) w punkcie, nad którym stoi.
  const k = await hak(page, (h) => h.kamera);
  const s = await hak(page, (h) => h.srodek);
  const terenPod = await page.evaluate(
    ([x, y]) =>
      (window as never as { __scena: Haki }).__scena.terenNmt.wysokosc(x as number, y as number),
    [k.pozycja[0] * 1000 + s[0], s[1] - k.pozycja[2] * 1000],
  );
  expect(k.pozycja[1] * 1000).toBeGreaterThan((terenPod as number) - baza);

  // Budżet wywołań rysowania: teren to te same dwa węzły co dotąd (limit planu: +1).
  const z = await hak(page, (h) => h.rysowania);
  expect(z).toBeLessThanOrEqual(bez + 1);
  expect(bledy).toEqual([]);
});

test('LOD: oszczędny poziom ma mniej trójkątów terenu niż najwyższy', async ({ page }) => {
  await otworz3D(page, true);
  const trojkaty = async (poziom: number) => {
    await hak(page, (h) => h.ustawPoziom(0));
    await page.evaluate(
      (p) => (window as never as { __scena: Haki }).__scena.ustawPoziom(p),
      poziom,
    );
    await page.waitForFunction(
      (p) => (window as never as { __scena: Haki }).__scena.jakosc.poziom === p,
      poziom,
    );
    await page.waitForTimeout(300);
    return hak(page, (h) => h.terenNmt.trojkaty);
  };
  const wysokie = await trojkaty(0);
  const niskie = await trojkaty(4);
  expect(niskie).toBeGreaterThan(0);
  expect(niskie).toBeLessThan(wysokie);
  expect(niskie).toBeLessThanOrEqual(2000 * 1.6);
});

test('spacer: oko = teren + 1650 mm w trzech punktach (±10 mm)', async ({ page }) => {
  test.setTimeout(90_000);
  await otworz3D(page, true);
  await hak(page, (h) => h.ustawPoziom(2));
  await page.getByRole('button', { name: 'Spacer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zakończ spacer' })).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((window as never as { __scena?: Haki }).__scena?.spacer),
  );
  const t = await hak(page, (h) => h.terenNmt);
  const baza = t.bazaMm as number;
  const probka = async () => {
    const stan = await hak(page, (h) => ({
      p: h.spacer?.pozycja as [number, number],
      k: h.kamera,
    }));
    const oko = stan.k.pozycja[1] * 1000;
    const oczekiwane = plaszczyzna(stan.p[0], stan.p[1]) - baza + 1650;
    expect(Math.abs(oko - oczekiwane)).toBeLessThanOrEqual(10);
    return { y: stan.p[1], oko };
  };
  const a = await probka();
  // Marsz w głąb działki (na północ: teren rośnie) — dwa kolejne punkty.
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(
    (y0) =>
      ((window as never as { __scena: Haki }).__scena.spacer?.pozycja[1] ?? 0) >
      (y0 as number) + 2_000,
    a.y,
  );
  const b = await probka();
  await page.waitForFunction(
    (y0) =>
      ((window as never as { __scena: Haki }).__scena.spacer?.pozycja[1] ?? 0) >
      (y0 as number) + 2_000,
    b.y,
  );
  await page.keyboard.up('KeyW');
  await page.keyboard.up('Shift');
  const c = await probka();
  expect(b.oko).toBeGreaterThan(a.oko);
  expect(c.oko).toBeGreaterThan(b.oko);
});
