import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { pole } from '@/geometria/wielokat';
import { swiatNaEkran, MAKS_SKALA } from '@/widok2d/kamera';
import {
  czyWProstokacie,
  prostokatWidoku,
  przytnijLamana,
  przytnijOdcinek,
  przytnijWielokat,
} from '@/widok2d/przycinanie';

const R = { x0: 0, y0: 0, x1: 100, y1: 100 };

describe('przytnijWielokat', () => {
  it('wielokąt w środku zostaje bez zmian, całkiem poza — znika', () => {
    const w: Punkt[] = [
      [10, 10],
      [90, 10],
      [50, 90],
    ];
    expect(przytnijWielokat(w, R)).toEqual(w);
    expect(
      przytnijWielokat(
        [
          [200, 200],
          [300, 200],
          [250, 300],
        ],
        R,
      ),
    ).toEqual([]);
  });

  it('duży prostokąt przycięty do widoku = widok', () => {
    const duzy: Punkt[] = [
      [-1e7, -1e7],
      [1e7, -1e7],
      [1e7, 1e7],
      [-1e7, 1e7],
    ];
    const p = przytnijWielokat(duzy, R);
    expect(pole(p)).toBeCloseTo(100 * 100, 6);
    expect(p.every((q) => czyWProstokacie(q, R))).toBe(true);
  });

  it('własność: wynik leży w prostokącie, a jego pole nie przekracza pola wejścia', () => {
    const wsp = fc.integer({ min: -500, max: 600 });
    fc.assert(
      fc.property(fc.array(fc.tuple(wsp, wsp), { minLength: 3, maxLength: 3 }), (w) => {
        const p = przytnijWielokat(w as Punkt[], R);
        for (const q of p) {
          expect(q[0]).toBeGreaterThanOrEqual(-1e-9);
          expect(q[0]).toBeLessThanOrEqual(100 + 1e-9);
        }
        expect(pole(p)).toBeLessThanOrEqual(pole(w as Punkt[]) + 1e-6);
      }),
    );
  });
});

describe('przytnijLamana (recenzja E2-04: linia ogrodzenia)', () => {
  it('cała w widoku — jeden kawałek z dokładnymi punktami', () => {
    const l: Punkt[] = [
      [10, 10],
      [50, 10],
      [50, 50],
    ];
    expect(przytnijLamana(l, R)).toEqual([l]);
  });

  it('wychodzi i wraca — dwa kawałki przycięte na krawędzi', () => {
    const l: Punkt[] = [
      [10, 50],
      [150, 50],
      [150, 80],
      [10, 80],
    ];
    expect(przytnijLamana(l, R)).toEqual([
      [
        [10, 50],
        [100, 50],
      ],
      [
        [100, 80],
        [10, 80],
      ],
    ]);
  });

  it('całkiem poza widokiem — pusto; ogromne współrzędne przycięte do widoku', () => {
    expect(
      przytnijLamana(
        [
          [200, 200],
          [300, 300],
        ],
        R,
      ),
    ).toEqual([]);
    const [k] = przytnijLamana(
      [
        [-56_298, 50],
        [151_701, 50],
      ],
      R,
    );
    expect(k).toHaveLength(2);
    const [[x0, y0] = [NaN, NaN], [x1, y1] = [NaN, NaN]] = k ?? [];
    expect(x0).toBeCloseTo(0, 6);
    expect(y0).toBe(50);
    expect(x1).toBeCloseTo(100, 6);
    expect(y1).toBe(50);
  });

  it('własność: każdy punkt każdego kawałka leży w prostokącie', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(fc.integer({ min: -500, max: 600 }), fc.integer({ min: -500, max: 600 })),
          {
            minLength: 2,
            maxLength: 8,
          },
        ),
        (l) => {
          for (const k of przytnijLamana(l, R)) {
            expect(k.length).toBeGreaterThanOrEqual(2);
            for (const p of k)
              expect(
                czyWProstokacie(p, { x0: -1e-9, y0: -1e-9, x1: 100 + 1e-9, y1: 100 + 1e-9 }),
              ).toBe(true);
          }
        },
      ),
    );
  });
});

describe('przytnijOdcinek', () => {
  it.each<[Punkt, Punkt, [Punkt, Punkt] | null]>([
    [
      [10, 10],
      [90, 90],
      [
        [10, 10],
        [90, 90],
      ],
    ],
    [
      [-100, 50],
      [200, 50],
      [
        [0, 50],
        [100, 50],
      ],
    ],
    [
      [50, -100],
      [50, 200],
      [
        [50, 0],
        [50, 100],
      ],
    ],
    [[200, 200], [300, 300], null],
    [[-10, 50], [-5, 50], null],
    [[50, 150], [60, 160], null],
  ])('%j → %j', (a, b, oczekiwane) => {
    expect(przytnijOdcinek(a, b, R)).toEqual(oczekiwane);
  });
});

describe('rzut działki 1 km przy największym przybliżeniu', () => {
  it('po przycięciu współrzędne mieszczą się w widoku z marginesem', () => {
    const rozmiar = { szerokosc: 800, wysokosc: 600 };
    const kamera = { srodek: [500_000, 10] as Punkt, skala: MAKS_SKALA };
    const naroznikiSwiat: Punkt[] = [
      [0, 0],
      [1_000_000, 0],
      [1_000_000, 20_000],
      [0, 20_000],
    ];
    const dzialka = naroznikiSwiat.map((p) => swiatNaEkran(kamera, rozmiar, p));
    expect(Math.max(...dzialka.map((p) => Math.abs(p[0])))).toBeGreaterThan(1e6);
    const widok = prostokatWidoku(rozmiar);
    const przyciete = przytnijWielokat(dzialka, widok);
    expect(przyciete.length).toBeGreaterThan(0);
    expect(przyciete.every((p) => czyWProstokacie(p, widok))).toBe(true);
  });
});
