import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  dopasuj,
  ekranNaSwiat,
  MAKS_SKALA,
  MIN_SKALA,
  przesun,
  przybliz,
  swiatNaEkran,
  type Kamera,
} from '@/widok2d/kamera';
import { krokSiatki, ladnaDlugosc, linieSiatki, podzialka } from '@/widok2d/siatka';

const R = { szerokosc: 800, wysokosc: 600 };
const DEMO = { min: [0, 0] as const, max: [20_800, 48_100] as const };

describe('kamera', () => {
  it('świat → ekran → świat; oś y odwrócona', () => {
    const k: Kamera = { srodek: [10_000, 20_000], skala: 0.05 };
    expect(swiatNaEkran(k, R, [10_000, 20_000])).toEqual([400, 300]);
    expect(swiatNaEkran(k, R, [10_000, 21_000])).toEqual([400, 250]); // wyżej w świecie = wyżej na ekranie
    fc.assert(
      fc.property(
        fc.integer({ min: -1e6, max: 1e6 }),
        fc.integer({ min: -1e6, max: 1e6 }),
        (x, y) => {
          const [sx, sy] = ekranNaSwiat(k, R, swiatNaEkran(k, R, [x, y]));
          expect(sx).toBeCloseTo(x, 6);
          expect(sy).toBeCloseTo(y, 6);
        },
      ),
    );
  });

  it('dopasuj: działka demo mieści się z marginesem i jest na środku', () => {
    const k = dopasuj(DEMO, R, 40);
    expect(k.srodek).toEqual([10_400, 24_050]);
    const [, gora] = swiatNaEkran(k, R, [0, 48_100]);
    const [, dol] = swiatNaEkran(k, R, [0, 0]);
    expect(gora).toBeCloseTo(40, 6);
    expect(dol).toBeCloseTo(560, 6);
  });

  it('dopasuj: zerowa obwiednia i maleńki ekran nie dają nieskończoności', () => {
    expect(dopasuj({ min: [5, 5], max: [5, 5] }, R).skala).toBe(MAKS_SKALA);
    expect(dopasuj(DEMO, { szerokosc: 10, wysokosc: 10 }).skala).toBe(MIN_SKALA);
  });

  it('przybliż: punkt pod kursorem zostaje na miejscu; skala ograniczona', () => {
    const k = dopasuj(DEMO, R);
    const kursor: [number, number] = [123, 456];
    const przed = ekranNaSwiat(k, R, kursor);
    const k2 = przybliz(k, R, 3, kursor);
    expect(k2.skala).toBeCloseTo(k.skala * 3, 12);
    const po = ekranNaSwiat(k2, R, kursor);
    expect(po[0]).toBeCloseTo(przed[0], 6);
    expect(po[1]).toBeCloseTo(przed[1], 6);
    expect(przybliz(k, R, 1e9, kursor).skala).toBe(MAKS_SKALA);
    expect(przybliz(k, R, 1e-9, kursor).skala).toBe(MIN_SKALA);
  });

  it('przesuń: obraz idzie za palcem/myszą', () => {
    const k: Kamera = { srodek: [0, 0], skala: 0.1 };
    const k2 = przesun(k, 100, 50);
    // Punkt, który był w środku ekranu, jest teraz 100 px w prawo i 50 px w dół.
    expect(swiatNaEkran(k2, R, [0, 0])).toEqual([500, 350]);
  });

  it('największe przybliżenie: 1 cm = 100 px, a współrzędne ekranowe pozostają małe', () => {
    const k: Kamera = { srodek: [9_999_000, 9_999_000], skala: MAKS_SKALA };
    expect(swiatNaEkran(k, R, [9_999_010, 9_999_000])[0] - 400).toBeCloseTo(100, 6);
    const [x, y] = swiatNaEkran(k, R, [9_999_000, 9_999_000]);
    expect(Math.abs(x)).toBeLessThan(1e4);
    expect(Math.abs(y)).toBeLessThan(1e4);
  });
});

describe('siatka i podziałka', () => {
  it('ładne długości 1-2-5', () => {
    expect([0.3, 1, 1.1, 3, 7, 12, 20, 21, 4999, 5001].map(ladnaDlugosc)).toEqual([
      1, 1, 2, 5, 10, 20, 20, 50, 5000, 10_000,
    ]);
  });

  it('krok siatki: co najmniej 16 px', () => {
    expect(krokSiatki(MAKS_SKALA)).toBe(2); // 2 mm = 20 px
    expect(krokSiatki(0.016)).toBe(1000);
    expect(krokSiatki(0.0159)).toBe(2000);
  });

  it('linie siatki pokrywają widoczny obszar', () => {
    const k: Kamera = { srodek: [10_000, 20_000], skala: 0.016 };
    const s = linieSiatki(k, R);
    expect(s.krok).toBe(1000);
    expect(s.glowneCo).toBe(10);
    // Widać x od −15 000 do 35 000 mm.
    expect(s.pionowe[0]).toBe(-15_000);
    expect(s.pionowe.at(-1)).toBe(35_000);
    expect(s.pionowe.every((x) => x % 1000 === 0)).toBe(true);
    expect(s.poziome.length).toBeGreaterThan(0);
    expect(linieSiatki({ ...k, skala: 0.008 }, R).glowneCo).toBe(5);
  });

  it.each([
    [0.02, 5000, '5 m'],
    [MAKS_SKALA, 10, '1 cm'],
    [1, 100, '10 cm'],
    [5, 20, '2 cm'],
    [30, 2, '2 mm'],
    [1e-4, 1_000_000, '1000 m'],
  ])(
    'podziałka przy skali %f px/mm: %i mm („%s”), nie dłuższa niż 120 px',
    (skala, mm, etykieta) => {
      const p = podzialka(skala);
      expect(p).toEqual({ dlugosc: mm, px: mm * skala, etykieta });
      expect(p.px).toBeLessThanOrEqual(120);
    },
  );
});
