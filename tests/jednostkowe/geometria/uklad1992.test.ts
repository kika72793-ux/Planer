import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { geograficzne1992, stopnie1992, zbieznoscPoludnikow1992 } from '@/geometria/uklad1992';

// Odwzorowanie wprost (Snyder 8-9…8-11) — tylko w teście, do sprawdzenia odwrotnego.
const A = 6_378_137;
const F = 1 / 298.257222101;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const K0 = 0.9993;
const L0 = (19 * Math.PI) / 180;

function wprost(fi: number, lambda: number): [number, number] {
  const n = A / Math.sqrt(1 - E2 * Math.sin(fi) ** 2);
  const t = Math.tan(fi) ** 2;
  const c = EP2 * Math.cos(fi) ** 2;
  const a = (lambda - L0) * Math.cos(fi);
  const m =
    A *
    ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * fi -
      ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * fi) +
      ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * fi) -
      ((35 * E2 ** 3) / 3072) * Math.sin(6 * fi));
  const x =
    K0 *
      n *
      (a + ((1 - t + c) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * EP2) * a ** 5) / 120) +
    500_000;
  const y =
    K0 *
      (m +
        n *
          Math.tan(fi) *
          (a ** 2 / 2 +
            ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 +
            ((61 - 58 * t + t * t + 600 * c - 330 * EP2) * a ** 6) / 720)) -
    5_300_000;
  return [x, y];
}

const st = (x: number) => (x * Math.PI) / 180;
const polska = fc.tuple(
  fc.double({ min: 49, max: 55, noNaN: true }),
  fc.double({ min: 14, max: 24.2, noNaN: true }),
);

describe('układ PL-1992 (EPSG:2180)', () => {
  it('na południku 19° wschód = 500 000 m, zbieżność 0', () => {
    const [e, n] = wprost(st(52), st(19));
    expect(e).toBeCloseTo(500_000, 6);
    expect(zbieznoscPoludnikow1992(e, n)).toBeCloseTo(0, 9);
  });

  it('odwrotne odwzorowanie odwraca odwzorowanie wprost (< 1e-8 rad ≈ 6 cm)', () => {
    fc.assert(
      fc.property(polska, ([fi, la]) => {
        const [e, n] = wprost(st(fi), st(la));
        const g = geograficzne1992(e, n);
        expect(Math.abs(g.fi - st(fi))).toBeLessThan(1e-8);
        expect(Math.abs(g.lambda - st(la))).toBeLessThan(1e-8);
      }),
    );
  });

  it('zbieżność = kierunek północy geograficznej w siatce (różnica < 0,001°)', () => {
    fc.assert(
      fc.property(polska, ([fi, la]) => {
        const [e0, n0] = wprost(st(fi), st(la));
        const [e1, n1] = wprost(st(fi + 1e-5), st(la));
        // Kąt od osi „północ siatki” do północy geograficznej, zgodnie z zegarem.
        const kierunek = (Math.atan2(e1 - e0, n1 - n0) * 180) / Math.PI;
        expect(Math.abs(-zbieznoscPoludnikow1992(e0, n0) - kierunek)).toBeLessThan(1e-3);
      }),
    );
  });

  it('stopnie1992: południk 19° i punkt w obie strony w granicy 1 m', () => {
    const [e, n] = wprost(st(52), st(19));
    const g = stopnie1992(e, n);
    expect(Math.abs(g.dlugosc - 19)).toBeLessThan(0.001);
    expect(Math.abs(g.szerokosc - 52)).toBeLessThan(0.001);
    // Warszawa (Pałac Kultury i Nauki) 52,2319°N 21,0067°E: w obie strony ≤ 1 m (≈ 1e-5°).
    const [e2, n2] = wprost(st(52.2319), st(21.0067));
    expect(e2).toBeGreaterThan(630_000);
    expect(e2).toBeLessThan(650_000);
    const w = stopnie1992(e2, n2);
    expect(Math.abs(w.szerokosc - 52.2319)).toBeLessThan(1e-5);
    expect(Math.abs(w.dlugosc - 21.0067)).toBeLessThan(1e-5);
  });
});
