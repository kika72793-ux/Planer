import { expect, test, type Page } from '@playwright/test';
import {
  klawiaturaEkranowa,
  obrocDwomaPalcami,
  przeciagnij,
  przesunDwomaPalcami,
  przytrzymaj,
  sesjaDotyku,
  srodekElementu,
  stuknij,
  szczypnij,
} from './dotyk';

/*
 * E20-00b — test samosprawdzający pomocnika gestów: element testowy z nasłuchem `pointer*`
 * zapisuje, jakie wskaźniki dostał. Bez tego testu gesty mogłyby „przechodzić” bez dotyku.
 */

interface Zapis {
  typ: string;
  id: number;
  rodzaj: string;
  x: number;
  y: number;
}

test.beforeEach(async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== 'chromium', 'gest dotykowy przez CDP (Chromium, dotyk)');
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width">
    <body style="margin:0"><div id="cel" style="position:fixed;inset:0;touch-action:none"></div>
    <script>
      window.zapisy = [];
      const cel = document.getElementById('cel');
      for (const typ of ['pointerdown','pointermove','pointerup','pointercancel']) {
        cel.addEventListener(typ, (e) => window.zapisy.push(
          { typ, id: e.pointerId, rodzaj: e.pointerType, x: e.clientX, y: e.clientY }));
      }
      window.longTap = 0;
    </script></body>`);
});

const zapisy = (page: Page) =>
  page.evaluate(() => (window as unknown as { zapisy: Zapis[] }).zapisy.slice());

function ma<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('brak wartości w teście');
  return v;
}

const odleglosc = (a: Zapis, b: Zapis) => Math.hypot(a.x - b.x, a.y - b.y);

/** Odległość między dwoma wskaźnikami: pierwsza para pozycji po obu `pointerdown` i ostatnia. */
function odlegloscPoczatkowaIKoncowa(z: Zapis[]) {
  const ids = [...new Set(z.filter((s) => s.typ === 'pointerdown').map((s) => s.id))];
  expect(ids, 'dwa różne wskaźniki').toHaveLength(2);
  const pozycja = (id: number, ostatni: boolean) => {
    const moje = z.filter((s) => s.id === id && s.typ !== 'pointerup');
    const w = ostatni ? moje[moje.length - 1] : moje[0];
    if (!w) throw new Error('brak zapisu');
    return w;
  };
  const [a, b] = ids as [number, number];
  return {
    start: odleglosc(pozycja(a, false), pozycja(b, false)),
    koniec: odleglosc(pozycja(a, true), pozycja(b, true)),
    rodzaje: new Set(z.map((s) => s.rodzaj)),
  };
}

test('szczypnięcie ×2: dwa wskaźniki „touch”, odległość ×2 ± 1 px', async ({ page }) => {
  const cdp = await sesjaDotyku(page);
  const srodek = await srodekElementu(page.locator('#cel'));
  await szczypnij(cdp, srodek, 2);
  const { start, koniec, rodzaje } = odlegloscPoczatkowaIKoncowa(await zapisy(page));
  expect([...rodzaje]).toEqual(['touch']);
  expect(start).toBeCloseTo(120, 0);
  expect(Math.abs(koniec - 2 * start)).toBeLessThanOrEqual(1);
});

test('szczypnięcie ×0,5: odległość maleje o połowę ± 1 px', async ({ page }) => {
  const cdp = await sesjaDotyku(page);
  await szczypnij(cdp, await srodekElementu(page.locator('#cel')), 0.5);
  const { start, koniec } = odlegloscPoczatkowaIKoncowa(await zapisy(page));
  expect(Math.abs(koniec - start / 2)).toBeLessThanOrEqual(1);
});

test('przesunięcie dwoma palcami: odległość stała, środek przesunięty o delta', async ({
  page,
}) => {
  const cdp = await sesjaDotyku(page);
  const srodek = await srodekElementu(page.locator('#cel'));
  await przesunDwomaPalcami(cdp, srodek, { x: 40, y: -30 });
  const z = await zapisy(page);
  const { start, koniec } = odlegloscPoczatkowaIKoncowa(z);
  expect(Math.abs(koniec - start)).toBeLessThanOrEqual(1);
  const ostatnie = z.filter((s) => s.typ === 'pointermove').slice(-2);
  const sx = (ma(ostatnie[0]).x + ma(ostatnie[1]).x) / 2;
  const sy = (ma(ostatnie[0]).y + ma(ostatnie[1]).y) / 2;
  expect(Math.abs(sx - (srodek.x + 40))).toBeLessThanOrEqual(1);
  expect(Math.abs(sy - (srodek.y - 30))).toBeLessThanOrEqual(1);
});

test('obrót dwoma palcami: odległość stała, kąt zmienia się o zadaną wartość ± 1°', async ({
  page,
}) => {
  const cdp = await sesjaDotyku(page);
  await obrocDwomaPalcami(cdp, await srodekElementu(page.locator('#cel')), 30);
  const z = await zapisy(page);
  const { start, koniec } = odlegloscPoczatkowaIKoncowa(z);
  expect(Math.abs(koniec - start)).toBeLessThanOrEqual(1);
  const ruchy = z.filter((s) => s.typ === 'pointermove');
  const [a, b] = [ma(ruchy[ruchy.length - 2]), ma(ruchy[ruchy.length - 1])];
  const [p, q] = a.id < b.id ? [a, b] : [b, a];
  const kat = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
  expect(Math.abs(kat - 30)).toBeLessThanOrEqual(1);
});

test('stuknięcie, przytrzymanie i przeciągnięcie: jeden wskaźnik „touch”, właściwa trasa', async ({
  page,
}) => {
  const cdp = await sesjaDotyku(page);
  const s = await srodekElementu(page.locator('#cel'));
  await stuknij(cdp, s);
  let z = await zapisy(page);
  expect(z.map((x) => x.typ)).toEqual(['pointerdown', 'pointerup']);
  expect(z.every((x) => x.rodzaj === 'touch')).toBe(true);

  await page.evaluate(() => ((window as unknown as { zapisy: Zapis[] }).zapisy.length = 0));
  const t0 = Date.now();
  await przytrzymaj(cdp, s, 400);
  expect(Date.now() - t0).toBeGreaterThanOrEqual(400);
  expect((await zapisy(page)).map((x) => x.typ)).toEqual(['pointerdown', 'pointerup']);

  await page.evaluate(() => ((window as unknown as { zapisy: Zapis[] }).zapisy.length = 0));
  await przeciagnij(cdp, s, { x: s.x + 80, y: s.y + 40 }, 4);
  z = await zapisy(page);
  const ruchy = z.filter((x) => x.typ === 'pointermove');
  expect(ruchy).toHaveLength(4);
  expect(ma(ruchy[3]).x).toBeCloseTo(s.x + 80, 0);
  expect(ma(ruchy[3]).y).toBeCloseTo(s.y + 40, 0);
  expect(new Set(z.map((x) => x.id)).size).toBe(1);
});

test('klawiatura ekranowa: zmniejsza widok do ułamka, wysyła resize visualViewport, 1 przywraca', async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as { resizy: number };
    w.resizy = 0;
    window.visualViewport?.addEventListener('resize', () => w.resizy++);
  });
  const przed = ma(page.viewportSize());
  const h = await klawiaturaEkranowa(page, 0.5);
  expect(h).toBe(Math.round(przed.height * 0.5));
  expect(await page.evaluate(() => window.innerHeight)).toBe(h);
  expect(
    await page.evaluate(() => (window as unknown as { resizy: number }).resizy),
  ).toBeGreaterThan(0);
  await klawiaturaEkranowa(page, 1);
  expect(page.viewportSize()).toEqual(przed);
});
