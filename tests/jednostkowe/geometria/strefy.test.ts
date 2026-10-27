import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import {
  czyWObszarze,
  obszarOdsuniety,
  otoczenie,
  pasPrzyBrzegu,
  poleObszaru,
  TOLERANCJA_LUKU,
  type Obszar,
} from '@/geometria/strefy';
import {
  obwiednia,
  odlegloscOdBrzegu,
  pole,
  polozeniePunktu,
  prostokat,
  type Wielokat,
} from '@/geometria/wielokat';

const DEMO: Wielokat = [
  [0, 0],
  [20_800, 0],
  [20_800, 48_100],
  [0, 48_100],
];

const L: Wielokat = [
  [0, 0],
  [20_000, 0],
  [20_000, 10_000],
  [10_000, 10_000],
  [10_000, 30_000],
  [0, 30_000],
];

/** Pas przy granicy strefy, w którym przybliżenie łuków może zmienić wynik (+ zaokrąglenie do µm). */
const MARGINES = TOLERANCJA_LUKU + 0.002;

function jedynyObrys(o: Obszar): Wielokat {
  expect(o).toHaveLength(1);
  expect(o[0]).toHaveLength(1);
  return o[0]?.[0] ?? [];
}

describe('obszarOdsuniety (bufor wewnętrzny)', () => {
  it('działka demo, 4 m: prostokąt 12,80 × 40,10 m', () => {
    const obrys = jedynyObrys(obszarOdsuniety(DEMO, 4000));
    const { min, max } = obwiednia(obrys);
    expect(min[0]).toBeCloseTo(4000, 6);
    expect(min[1]).toBeCloseTo(4000, 6);
    expect(max[0]).toBeCloseTo(16_800, 6);
    expect(max[1]).toBeCloseTo(44_100, 6);
    expect(pole(obrys)).toBeCloseTo(12_800 * 40_100, 0);
  });

  it('L, 2 m: zgodny z definicją odległości od granicy (próbkowanie)', () => {
    const d = 2000;
    const obszar = obszarOdsuniety(L, d);
    fc.assert(
      fc.property(
        fc.integer({ min: -1000, max: 21_000 }),
        fc.integer({ min: -1000, max: 31_000 }),
        (x, y) => {
          const p: Punkt = [x, y];
          const odl = odlegloscOdBrzegu(p, L);
          // Pomijamy wąski pas przy granicy strefy, gdzie działa przybliżenie łuków.
          if (Math.abs(odl - d) <= MARGINES) return;
          const oczekiwane = polozeniePunktu(p, L) === 'wewnatrz' && odl > d;
          expect(czyWObszarze(p, obszar)).toBe(oczekiwane);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('L: przy wklęsłym narożniku strefa jest zaokrąglona (odległość do wierzchołka)', () => {
    const obszar = obszarOdsuniety(L, 2000);
    // 1,5 m od obu ramion, ale 2,12 m od wierzchołka [10000, 10000] — wolno.
    expect(czyWObszarze([8500, 8500], obszar)).toBe(true);
    // 1,9 m od narożnika po przekątnej — nie wolno.
    expect(czyWObszarze([8700, 8700], obszar)).toBe(false);
  });

  it('za szeroka strefa: pusty obszar; d ≤ 0: cały wielokąt', () => {
    expect(obszarOdsuniety(DEMO, 11_000)).toEqual([]);
    expect(obszarOdsuniety(DEMO, 0)).toEqual([[DEMO]]);
  });
});

describe('pasPrzyBrzegu', () => {
  it('działka demo, 4 m: pas z otworem, pole = działka − obszar odsunięty', () => {
    const pas = pasPrzyBrzegu(DEMO, 4000);
    expect(pas).toHaveLength(1);
    expect(pas[0]).toHaveLength(2); // obrys + otwór
    expect(poleObszaru(pas)).toBeCloseTo(pole(DEMO) - 12_800 * 40_100, 0);
    expect(czyWObszarze([2000, 20_000], pas)).toBe(true);
    expect(czyWObszarze([10_000, 20_000], pas)).toBe(false);
    expect(czyWObszarze([-1, 20_000], pas)).toBe(false);
  });

  it('d ≤ 0: brak pasa', () => {
    expect(pasPrzyBrzegu(DEMO, 0)).toEqual([]);
  });
});

describe('otoczenie', () => {
  it('kwadrat 2 × 2 m, 1 m: pole jak z definicji (z dokładnością łuków)', () => {
    const kwadrat = prostokat([0, 0], [2000, 2000], 0);
    const dokladne = 2000 * 2000 + 4 * 2000 * 1000 + Math.PI * 1000 * 1000;
    const p = poleObszaru(otoczenie(kwadrat, 1000));
    // Łuki wpisane w okrąg z odchyleniem ≤ TOLERANCJA_LUKU: pole mniejsze najwyżej o obwód × tolerancję.
    expect(p).toBeLessThanOrEqual(dokladne);
    expect(p).toBeGreaterThanOrEqual(dokladne - 2 * Math.PI * 1000 * TOLERANCJA_LUKU);
    expect(otoczenie(kwadrat, 0)).toEqual([[kwadrat]]);
  });

  it('L, 3 m: zgodne z definicją odległości (próbkowanie)', () => {
    const d = 3000;
    const obszar = otoczenie(L, d);
    fc.assert(
      fc.property(
        fc.integer({ min: -5000, max: 25_000 }),
        fc.integer({ min: -5000, max: 35_000 }),
        (x, y) => {
          const p: Punkt = [x, y];
          const wSrodku = polozeniePunktu(p, L) !== 'na-zewnatrz';
          const odl = wSrodku ? 0 : odlegloscOdBrzegu(p, L);
          if (Math.abs(odl - d) <= MARGINES) return;
          expect(czyWObszarze(p, obszar)).toBe(odl < d);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('obrócony dom: otoczenie zawiera każdy punkt w odległości ≤ d od narożnika', () => {
    const dom = prostokat([5400, 12_000], [10_000, 8000], 3000);
    const obszar = otoczenie(dom, 5000);
    for (const [x, y] of dom) {
      for (let k = 0; k < 16; k++) {
        const kat = (k * Math.PI) / 8;
        const p: Punkt = [x + (5000 - 1) * Math.cos(kat), y + (5000 - 1) * Math.sin(kat)];
        expect(czyWObszarze(p, obszar)).toBe(true);
      }
    }
  });
});

describe('poleObszaru i czyWObszarze', () => {
  it('obszar z otworem i pusty obszar', () => {
    const obrys = prostokat([0, 0], [10, 10], 0);
    const otwor = prostokat([2, 2], [2, 2], 0);
    expect(poleObszaru([[obrys, otwor]])).toBe(96);
    expect(poleObszaru([])).toBe(0);
    expect(poleObszaru([[]])).toBe(0);
    expect(czyWObszarze([3, 3], [[obrys, otwor]])).toBe(false);
    expect(czyWObszarze([2, 3], [[obrys, otwor]])).toBe(true); // brzeg otworu należy do obszaru
    expect(czyWObszarze([1, 1], [[]])).toBe(false);
  });
});
