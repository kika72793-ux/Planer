import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { odlegloscPunktow, type Punkt } from '@/geometria/odcinki';
import { polozeniePunktu, prostokat } from '@/geometria/wielokat';
import { projektDemo } from '@/projekt/demo';
import { obrysL } from '@/projekt/obrys';
import { ProjektSchemat, type Dom } from '@/projekt/schemat';
import { dlugoscSciany, idSciany, scianyDomu } from '@/projekt/sciany';

const demo = (): Dom => {
  const d = projektDemo().objects[0];
  if (d?.type !== 'house') throw new Error('brak domu demo');
  return structuredClone(d);
};

describe('scianyDomu (E2-01)', () => {
  // E2-11 (ADR-020): ściany numerowane bokami obrysu; N i W biegną teraz w obiegu przeciwnym
  // do ruchu wskazówek zegara — N: (w,d) → (0,d), W: (0,d) → (0,0) (świadoma zmiana testu).
  it('dom demo: cztery ściany 0–3 (S, E, N, W) z identyfikatorami i dokładnymi narożnikami', () => {
    const s = scianyDomu(demo());
    expect(s.map((x) => x.id)).toEqual(['dom-1/0', 'dom-1/1', 'dom-1/2', 'dom-1/3']);
    expect(s.map((x) => x.bok)).toEqual([0, 1, 2, 3]);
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
        [15_400, 22_000],
        [5400, 22_000],
      ],
      [
        [5400, 22_000],
        [5400, 12_000],
      ],
    ]);
    expect(s.map((x) => x.normalna)).toEqual([
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]);
  });

  it('otwór na ścianie 2 (N): `at` od początku boku (narożnik wschodni); flaga „z otworami”', () => {
    const [S, E, N, W] = scianyDomu(demo());
    // drzwi-1: at 5000 od (15 400, 22 000) w stronę zachodu — to samo miejsce co at 4000 w v6.
    expect(N?.otwory.map((o) => [o.otwor.id, o.od, o.do])).toEqual([
      ['drzwi-1', [10_400, 22_000], [9400, 22_000]],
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
      side: 0,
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
            walls: [{ side: 1, openings: [{ id: 'o', kind: 'window', at, width: 100 }] }],
          };
          const obrys = prostokat(pos, size, rot);
          const sciany = scianyDomu(d);
          sciany.forEach((s, i) => {
            expect(s.dlugosc).toBe(dlugoscSciany(d, i));
            expect(s.dlugosc).toBe(i % 2 === 0 ? size[0] : size[1]);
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

  it('idSciany i dlugoscSciany: numer boku; bok spoza obrysu ma długość 0', () => {
    expect(idSciany('dom-1', 5)).toBe('dom-1/5');
    expect(dlugoscSciany({ size: [3000, 4000] }, 4)).toBe(0);
    // Ściana ukośna: długość rzeczywista (trójkąt 3-4-5 → 5000, √(1000² + 1000²)).
    const trojkat = { size: [4000, 3000] as [number, number], outline: obrysTrojkata };
    expect(dlugoscSciany(trojkat, 1)).toBe(5000);
    expect(
      dlugoscSciany(
        {
          size: [1000, 1000],
          outline: [
            [0, 0],
            [1000, 0],
            [0, 1000],
          ],
        },
        1,
      ),
    ).toBeCloseTo(Math.SQRT2 * 1000, 9);
  });
});

const obrysTrojkata: [number, number][] = [
  [0, 0],
  [4000, 0],
  [0, 3000],
];

/** Dom „L” 12 × 10 m z wycięciem 5 × 4 m i otworem 1 m od początku każdej ściany. */
const domL = (pos: [number, number], rot: number): Dom => ({
  ...demo(),
  pos,
  rot,
  size: [12_000, 10_000],
  outline: obrysL(12_000, 10_000, 5000, 4000),
  roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
  walls: [0, 1, 2, 3, 4, 5].map((side) => ({
    side,
    openings: [
      {
        id: `okno-${side + 1}`,
        kind: 'window' as const,
        at: 1000,
        width: 1000,
        floor: 'dom-1-parter',
      },
    ],
  })),
});

describe('kryterium E2-11: dom w kształcie „L” ma 6 ścian z identyfikatorami', () => {
  it('rot 0: ściany dom-1/0…5 — początki, końce, długości, normalne i otwory', () => {
    const dom = domL([2000, 3000], 0);
    const p = projektDemo();
    expect(ProjektSchemat.safeParse({ ...p, objects: [dom] }).success).toBe(true);
    const s = scianyDomu(dom);
    expect(s.map((x) => x.id)).toEqual([
      'dom-1/0',
      'dom-1/1',
      'dom-1/2',
      'dom-1/3',
      'dom-1/4',
      'dom-1/5',
    ]);
    expect(s.map((x) => [x.od, x.do])).toEqual([
      [
        [2000, 3000],
        [14_000, 3000],
      ],
      [
        [14_000, 3000],
        [14_000, 9000],
      ],
      [
        [14_000, 9000],
        [9000, 9000],
      ],
      [
        [9000, 9000],
        [9000, 13_000],
      ],
      [
        [9000, 13_000],
        [2000, 13_000],
      ],
      [
        [2000, 13_000],
        [2000, 3000],
      ],
    ]);
    expect(s.map((x) => x.dlugosc)).toEqual([12_000, 6000, 5000, 4000, 7000, 10_000]);
    expect(s.map((x) => x.normalna)).toEqual([
      [0, -1],
      [1, 0],
      [0, 1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]);
    expect(s.map((x) => x.otwory.map((o) => [o.otwor.id, o.od, o.do]))).toEqual([
      [['okno-1', [3000, 3000], [4000, 3000]]],
      [['okno-2', [14_000, 4000], [14_000, 5000]]],
      [['okno-3', [13_000, 9000], [12_000, 9000]]],
      [['okno-4', [9000, 10_000], [9000, 11_000]]],
      [['okno-5', [8000, 13_000], [7000, 13_000]]],
      [['okno-6', [2000, 12_000], [2000, 11_000]]],
    ]);
    expect(s.every((x) => x.zOtworami)).toBe(true);
  });

  it('rot 9000: te same identyfikatory i długości, narożniki i normalne obrócone (całkowite)', () => {
    const s = scianyDomu(domL([20_000, 1000], 9000));
    expect(s.map((x) => x.id)).toEqual([
      'dom-1/0',
      'dom-1/1',
      'dom-1/2',
      'dom-1/3',
      'dom-1/4',
      'dom-1/5',
    ]);
    expect(s.map((x) => x.od)).toEqual([
      [20_000, 1000],
      [20_000, 13_000],
      [14_000, 13_000],
      [14_000, 8000],
      [10_000, 8000],
      [10_000, 1000],
    ]);
    expect(s.map((x) => x.do)).toEqual([
      [20_000, 13_000],
      [14_000, 13_000],
      [14_000, 8000],
      [10_000, 8000],
      [10_000, 1000],
      [20_000, 1000],
    ]);
    expect(s.map((x) => x.dlugosc)).toEqual([12_000, 6000, 5000, 4000, 7000, 10_000]);
    expect(s.map((x) => x.normalna)).toEqual([
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]);
    expect(s.map((x) => x.otwory.map((o) => [o.od, o.do]))).toEqual([
      [
        [
          [20_000, 2000],
          [20_000, 3000],
        ],
      ],
      [
        [
          [19_000, 13_000],
          [18_000, 13_000],
        ],
      ],
      [
        [
          [14_000, 12_000],
          [14_000, 11_000],
        ],
      ],
      [
        [
          [13_000, 8000],
          [12_000, 8000],
        ],
      ],
      [
        [
          [10_000, 7000],
          [10_000, 6000],
        ],
      ],
      [
        [
          [11_000, 1000],
          [12_000, 1000],
        ],
      ],
    ]);
    for (const x of s) {
      for (const v of [...x.od, ...x.do, ...x.normalna]) expect(Object.is(v, -0)).toBe(false);
    }
  });
});
