import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { odlegloscPunktow, type Punkt } from '@/geometria/odcinki';
import { polozeniePunktu, prostokat } from '@/geometria/wielokat';
import { projektDemo } from '@/projekt/demo';
import type { Dom } from '@/projekt/schemat';
import { dlugoscSciany, scianyDomu, STRONY_SCIAN } from '@/projekt/sciany';

const demo = (): Dom => {
  const d = projektDemo().objects[0];
  if (d?.type !== 'house') throw new Error('brak domu demo');
  return structuredClone(d);
};

describe('scianyDomu (E2-01)', () => {
  it('dom demo: cztery ściany S, E, N, W z identyfikatorami i dokładnymi narożnikami', () => {
    const s = scianyDomu(demo());
    expect(s.map((x) => x.id)).toEqual(['dom-1/S', 'dom-1/E', 'dom-1/N', 'dom-1/W']);
    expect(s.map((x) => [x.od, x.do])).toEqual([
      [
        [5400, 12_000],
        [15_400, 12_000],
      ],
      [
        [15_400, 12_000],
        [15_400, 22_000],
      ],
      [
        [5400, 22_000],
        [15_400, 22_000],
      ],
      [
        [5400, 12_000],
        [5400, 22_000],
      ],
    ]);
    expect(s.map((x) => x.normalna)).toEqual([
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]);
  });

  it('otwór na ścianie N: położenie od narożnika o mniejszej współrzędnej; flaga „z otworami”', () => {
    const [S, E, N, W] = scianyDomu(demo());
    expect(N?.otwory.map((o) => [o.otwor.id, o.od, o.do])).toEqual([
      ['drzwi-1', [9400, 22_000], [10_400, 22_000]],
    ]);
    expect([S, E, N, W].map((x) => x?.zOtworami)).toEqual([false, false, true, false]);
  });

  it('obrót o 90°: wyniki całkowite, bez ujemnego zera; ściana S patrzy na wschód', () => {
    const d: Dom = { ...demo(), pos: [0, 0], rot: 9000 };
    const [S] = scianyDomu(d);
    expect(S?.od).toEqual([0, 0]);
    expect(S?.do).toEqual([0, 10_000]);
    expect(S?.normalna).toEqual([1, 0]);
    for (const x of scianyDomu(d)) {
      for (const v of [...x.od, ...x.do, ...x.normalna]) expect(Object.is(v, -0)).toBe(false);
    }
  });

  it('otwory posortowane od początku ściany, niezależnie od kolejności w pliku', () => {
    const d = demo();
    d.walls.push({
      side: 'S',
      openings: [
        { id: 'okno-2', kind: 'window', at: 6000, width: 1000 },
        { id: 'okno-1', kind: 'window', at: 1000, width: 1000 },
      ],
    });
    expect(scianyDomu(d)[0]?.otwory.map((o) => o.otwor.id)).toEqual(['okno-1', 'okno-2']);
  });

  it('własność: dla dowolnego położenia, obrotu i rozmiaru ściany zgadzają się z obrysem', () => {
    fc.assert(
      fc.property(
        fc.tuple(
          fc.integer({ min: -50_000, max: 50_000 }),
          fc.integer({ min: -50_000, max: 50_000 }),
        ),
        fc.integer({ min: 0, max: 35_999 }),
        fc.tuple(fc.integer({ min: 1000, max: 30_000 }), fc.integer({ min: 1000, max: 30_000 })),
        fc.integer({ min: 0, max: 900 }),
        (pos, rot, size, at) => {
          const d: Dom = {
            ...demo(),
            pos,
            rot,
            size,
            walls: [{ side: 'E', openings: [{ id: 'o', kind: 'window', at, width: 100 }] }],
          };
          const obrys = prostokat(pos, size, rot);
          const sciany = scianyDomu(d);
          sciany.forEach((s, i) => {
            expect(s.dlugosc).toBe(dlugoscSciany(size, STRONY_SCIAN[i] ?? 'S'));
            expect(odlegloscPunktow(s.od, s.do)).toBeCloseTo(s.dlugosc, 6);
            // Końce ścian to narożniki obrysu.
            for (const p of [s.od, s.do]) {
              expect(obrys.some((q) => odlegloscPunktow(p, q) < 1e-6)).toBe(true);
            }
            // Normalna jednostkowa, na zewnątrz: punkt 1 mm za środkiem ściany leży poza domem.
            expect(Math.hypot(...s.normalna)).toBeCloseTo(1, 12);
            const srodek: Punkt = [(s.od[0] + s.do[0]) / 2, (s.od[1] + s.do[1]) / 2];
            const za: Punkt = [srodek[0] + s.normalna[0], srodek[1] + s.normalna[1]];
            const przed: Punkt = [srodek[0] - s.normalna[0], srodek[1] - s.normalna[1]];
            expect(polozeniePunktu(za, obrys)).toBe('na-zewnatrz');
            expect(polozeniePunktu(przed, obrys)).toBe('wewnatrz');
          });
          // Otwór na ścianie E: w odległości `at` od jej początku, szerokości 100 mm.
          const o = sciany[1]?.otwory[0];
          const E = sciany[1];
          if (!o || !E) throw new Error('brak otworu');
          expect(odlegloscPunktow(E.od, o.od)).toBeCloseTo(at, 6);
          expect(odlegloscPunktow(o.od, o.do)).toBeCloseTo(100, 6);
        },
      ),
      { numRuns: 300 },
    );
  });
});
