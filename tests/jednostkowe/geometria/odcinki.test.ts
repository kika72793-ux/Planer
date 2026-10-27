import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  czyOdcinkiSiePrzecinaja,
  czyPunktNaOdcinku,
  iloczynWektorowy,
  najblizszyPunktNaOdcinku,
  odlegloscOdcinkow,
  odlegloscPunktOdcinek,
  odlegloscPunktow,
  punktPrzeciecia,
  type Punkt,
} from '@/geometria/odcinki';
import { MAKS_WSPOLRZEDNA } from '@/wspolne/jednostki';

const wsp = fc.integer({ min: -100_000, max: 100_000 });
const punkt = fc.tuple(wsp, wsp);

describe('iloczynWektorowy', () => {
  it('znak mówi, po której stronie leży punkt', () => {
    expect(iloczynWektorowy([0, 0], [10, 0], [5, 5])).toBeGreaterThan(0);
    expect(iloczynWektorowy([0, 0], [10, 0], [5, -5])).toBeLessThan(0);
    expect(iloczynWektorowy([0, 0], [10, 0], [20, 0])).toBe(0);
  });

  it('jest dokładny na granicy zakresu współrzędnych (ADR-009)', () => {
    const M = MAKS_WSPOLRZEDNA;
    // Punkt odsunięty o 1 mm od prostej przez przeciwległe narożniki zakresu.
    expect(iloczynWektorowy([-M, -M], [M, M], [M - 1, M])).toBe(2 * M);
    expect(iloczynWektorowy([-M, -M], [M, M], [M - 1, M - 1])).toBe(0);
  });
});

describe('odległości', () => {
  it('punkt–punkt', () => {
    expect(odlegloscPunktow([0, 0], [3000, 4000])).toBe(5000);
  });

  it('punkt–odcinek: rzut wewnątrz, poza końcami, odcinek zerowy', () => {
    expect(odlegloscPunktOdcinek([5000, 4000], [0, 0], [10_000, 0])).toBe(4000);
    expect(odlegloscPunktOdcinek([-3000, 4000], [0, 0], [10_000, 0])).toBe(5000);
    expect(odlegloscPunktOdcinek([13_000, 4000], [0, 0], [10_000, 0])).toBe(5000);
    expect(odlegloscPunktOdcinek([3000, 4000], [0, 0], [0, 0])).toBe(5000);
    expect(najblizszyPunktNaOdcinku([5, 5], [0, 0], [0, 0])).toEqual([0, 0]);
    expect(najblizszyPunktNaOdcinku([5, 5], [0, 0], [10, 0])).toEqual([5, 0]);
  });

  it('odcinek–odcinek: rozłączne, przecinające się, równoległe', () => {
    expect(odlegloscOdcinkow([0, 0], [10, 0], [0, 4], [10, 4])).toBe(4);
    expect(odlegloscOdcinkow([0, 0], [10, 10], [0, 10], [10, 0])).toBe(0);
    expect(odlegloscOdcinkow([0, 0], [10, 0], [13, 4], [20, 4])).toBe(5);
  });

  it('własności: symetria, nieujemność, punkt–odcinek ≤ odległości do końców', () => {
    fc.assert(
      fc.property(punkt, punkt, punkt, punkt, (a, b, c, d) => {
        expect(odlegloscOdcinkow(a, b, c, d)).toBeCloseTo(odlegloscOdcinkow(c, d, a, b), 6);
        expect(odlegloscOdcinkow(a, b, c, d)).toBeGreaterThanOrEqual(0);
        const dp = odlegloscPunktOdcinek(c, a, b);
        expect(dp).toBeLessThanOrEqual(odlegloscPunktow(c, a) + 1e-9);
        expect(dp).toBeLessThanOrEqual(odlegloscPunktow(c, b) + 1e-9);
      }),
    );
  });
});

describe('przecięcia', () => {
  it.each<[string, Punkt, Punkt, Punkt, Punkt, boolean]>([
    ['krzyż', [0, 0], [10, 10], [0, 10], [10, 0], true],
    ['styk końcami', [0, 0], [10, 0], [10, 0], [10, 10], true],
    ['koniec na środku drugiego (T)', [0, 0], [10, 0], [5, 0], [5, 10], true],
    ['współliniowe nachodzące', [0, 0], [10, 0], [5, 0], [15, 0], true],
    ['współliniowe rozłączne', [0, 0], [10, 0], [11, 0], [15, 0], false],
    ['równoległe', [0, 0], [10, 0], [0, 1], [10, 1], false],
    ['prawie styk (1 mm)', [0, 0], [10, 0], [5, 1], [5, 10], false],
  ])('%s', (_, a, b, c, d, oczekiwane) => {
    expect(czyOdcinkiSiePrzecinaja(a, b, c, d)).toBe(oczekiwane);
    expect(czyOdcinkiSiePrzecinaja(c, d, a, b)).toBe(oczekiwane);
  });

  it('punkt na odcinku — dokładnie, z końcami', () => {
    expect(czyPunktNaOdcinku([5, 5], [0, 0], [10, 10])).toBe(true);
    expect(czyPunktNaOdcinku([10, 10], [0, 0], [10, 10])).toBe(true);
    expect(czyPunktNaOdcinku([11, 11], [0, 0], [10, 10])).toBe(false);
    expect(czyPunktNaOdcinku([5, 6], [0, 0], [10, 10])).toBe(false);
  });

  it('punkt przecięcia', () => {
    expect(punktPrzeciecia([0, 0], [10, 10], [0, 10], [10, 0])).toEqual([5, 5]);
    expect(punktPrzeciecia([0, 0], [10, 0], [10, 0], [10, 10])).toEqual([10, 0]);
    expect(punktPrzeciecia([0, 0], [10, 0], [0, 5], [10, 5])).toBeNull();
    expect(punktPrzeciecia([0, 0], [10, 0], [5, 0], [15, 0])).toBeNull();
    expect(punktPrzeciecia([0, 0], [10, 0], [5, 1], [5, 10])).toBeNull();
    expect(punktPrzeciecia([0, 0], [10, 0], [20, -5], [20, 5])).toBeNull();
  });

  it('własność: istnieje punkt przecięcia ⇒ odcinki się przecinają', () => {
    fc.assert(
      fc.property(punkt, punkt, punkt, punkt, (a, b, c, d) => {
        if (punktPrzeciecia(a, b, c, d)) expect(czyOdcinkiSiePrzecinaja(a, b, c, d)).toBe(true);
      }),
    );
  });
});
