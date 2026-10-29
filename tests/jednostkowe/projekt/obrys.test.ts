import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import {
  bledyObrysu,
  czyBokSkrajny,
  czyObrysProstokatny,
  MAKS_BOKOW_OBRYSU,
  obrysL,
  obrysLokalny,
  przeniesOtwory,
  rozpoznajL,
} from '@/projekt/obrys';

const L = obrysL(12_000, 10_000, 5000, 4000);

describe('obrys budynku (E2-11, ADR-020)', () => {
  it('obrysL: wierzchołki szablonu i rozpoznanie wymiarów', () => {
    expect(L).toEqual([
      [0, 0],
      [12_000, 0],
      [12_000, 6000],
      [7000, 6000],
      [7000, 10_000],
      [0, 10_000],
    ]);
    expect(rozpoznajL(L)).toEqual({ w: 12_000, d: 10_000, a: 5000, b: 4000 });
    expect(bledyObrysu(L, [12_000, 10_000])).toEqual([]);
  });

  it('rozpoznajL: prostokąt, inny wielokąt, przesunięty początek i brak obrysu — null', () => {
    expect(rozpoznajL(undefined)).toBeNull();
    expect(
      rozpoznajL([
        [0, 0],
        [1000, 0],
        [1000, 1000],
        [0, 1000],
      ]),
    ).toBeNull();
    // Ten sam kształt, inny wierzchołek początkowy.
    expect(rozpoznajL([...L.slice(1), L[0] as Punkt])).toBeNull();
    // Sześciokąt, który nie jest „L” (wierzchołek 3 nie na wysokości wierzchołka 2).
    expect(
      rozpoznajL([
        [0, 0],
        [12_000, 0],
        [12_000, 6000],
        [7000, 7000],
        [7000, 10_000],
        [0, 10_000],
      ]),
    ).toBeNull();
  });

  it('własność: obrysL dla 0 < a < w, 0 < b < d jest poprawny i rozpoznawany', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 50_000 }),
        fc.integer({ min: 2, max: 50_000 }),
        fc.integer({ min: 1, max: 49_999 }),
        fc.integer({ min: 1, max: 49_999 }),
        (w, d, a0, b0) => {
          const a = 1 + (a0 % (w - 1));
          const b = 1 + (b0 % (d - 1));
          const o = obrysL(w, d, a, b);
          expect(bledyObrysu(o, [w, d])).toEqual([]);
          expect(rozpoznajL(o)).toEqual({ w, d, a, b });
        },
      ),
      { numRuns: 200 },
    );
  });

  it('obrysLokalny i czyObrysProstokatny', () => {
    expect(obrysLokalny({ size: [3000, 4000] })).toEqual([
      [0, 0],
      [3000, 0],
      [3000, 4000],
      [0, 4000],
    ]);
    expect(obrysLokalny({ size: [12_000, 10_000], outline: L })).toEqual(L);
    expect(czyObrysProstokatny({ size: [3000, 4000] })).toBe(true);
    expect(
      czyObrysProstokatny({ size: [3000, 4000], outline: obrysLokalny({ size: [3000, 4000] }) }),
    ).toBe(true);
    expect(czyObrysProstokatny({ size: [12_000, 10_000], outline: L })).toBe(false);
    // Prostokąt od innego wierzchołka nie jest kanoniczny.
    expect(
      czyObrysProstokatny({
        size: [3000, 4000],
        outline: [
          [3000, 0],
          [3000, 4000],
          [0, 4000],
          [0, 0],
        ],
      }),
    ).toBe(false);
  });

  it.each([
    [
      '2 wierzchołki',
      [
        [0, 0],
        [1000, 0],
      ],
      [1000, 0],
      /od 3 do 64/,
    ],
    [
      '65 wierzchołków',
      Array.from({ length: MAKS_BOKOW_OBRYSU + 1 }, (_, i) => [i, i]),
      [64, 64],
      /od 3 do 64 wierzchołków \(ma 65\)/,
    ],
    [
      'ułamek',
      [
        [0, 0],
        [1000.5, 0],
        [0, 1000],
      ],
      [1000, 1000],
      /liczby całkowite/,
    ],
    [
      'ujemne',
      [
        [-1, 0],
        [1000, 0],
        [0, 1000],
      ],
      [1000, 1000],
      /liczby całkowite/,
    ],
    [
      'min x ≠ 0',
      [
        [100, 0],
        [1000, 0],
        [100, 1000],
      ],
      [1000, 1000],
      /najmniejsze x i y/,
    ],
    [
      'size ≠ obwiednia',
      [
        [0, 0],
        [1000, 0],
        [0, 1000],
      ],
      [1000, 900],
      /obwiednią obrysu: 1000 × 1000/,
    ],
    [
      'zerowy bok',
      [
        [0, 0],
        [1000, 0],
        [1000, 0],
        [0, 1000],
      ],
      [1000, 1000],
      /wierzchołki 1 i 2 są w tym samym miejscu/,
    ],
    [
      'zerowy bok ostatni–pierwszy',
      [
        [0, 0],
        [1000, 0],
        [0, 1000],
        [0, 0],
      ],
      [1000, 1000],
      /wierzchołki 3 i 0 są w tym samym miejscu/,
    ],
    [
      'boki współliniowe',
      [
        [0, 0],
        [500, 0],
        [1000, 0],
        [1000, 1000],
        [0, 1000],
      ],
      [1000, 1000],
      /boki 0 i 1 leżą na jednej prostej/,
    ],
    [
      'samoprzecięcie (kokardka)',
      [
        [0, 0],
        [1000, 1000],
        [1000, 0],
        [0, 1000],
      ],
      [1000, 1000],
      /przecina się sam/,
    ],
    [
      'obieg zgodny z ruchem wskazówek zegara',
      [
        [0, 0],
        [0, 1000],
        [1000, 1000],
        [1000, 0],
      ],
      [1000, 1000],
      /przeciwnej do ruchu wskazówek zegara/,
    ],
  ] as const)('bledyObrysu: %s', (_, outline, size, komunikat) => {
    const bledy = bledyObrysu(outline as unknown as Punkt[], size);
    expect(bledy.join('; ')).toMatch(komunikat);
  });

  it('czyBokSkrajny: w prostokącie każdy bok; w „L” boki 2 i 3 (wycięcie) nie', () => {
    const p = obrysLokalny({ size: [3000, 4000] });
    expect([0, 1, 2, 3].map((k) => czyBokSkrajny(p, k))).toEqual([true, true, true, true]);
    expect([0, 1, 2, 3, 4, 5].map((k) => czyBokSkrajny(L, k))).toEqual([
      true,
      true,
      false,
      false,
      true,
      true,
    ]);
    expect(czyBokSkrajny(L, 6)).toBe(false);
  });

  describe('przeniesOtwory', () => {
    const okno = (id: string, at: number, width = 1000) => ({
      id,
      kind: 'window' as const,
      at,
      width,
    });

    it('prostokąt → „L”: po geometrii, puste ściany znikają, spadek na skrajny bok', () => {
      const w = przeniesOtwory(
        {
          size: [12_000, 10_000],
          walls: [
            { side: 0, openings: [okno('a', 1000)] },
            { side: 2, openings: [okno('b', 6000), okno('c', 1000)] },
            { side: 3, openings: [] },
          ],
          roof: { type: 'shed', fall: 2, pitch: 1000, overhang: 0, windows: [] },
        },
        L,
      );
      expect(w).toEqual({
        outline: L,
        size: [12_000, 10_000],
        walls: [
          { side: 0, openings: [okno('a', 1000)] },
          { side: 4, openings: [okno('b', 1000)] },
        ],
        fall: 4,
        nieprzeniesione: ['c'],
      });
    });

    it('obrót kształtu bez boku o tej samej normalnej: spadek na skrajny bok o najbliższej normalnej', () => {
      // Trójkąt (0,0), (4000,0), (0,3000): brak boku „wschodniego”; z E (1) → przeciwprostokątna (1).
      const w = przeniesOtwory(
        {
          size: [4000, 3000],
          walls: [],
          roof: { type: 'shed', fall: 1, pitch: 1000, overhang: 0, windows: [] },
        },
        [
          [0, 0],
          [4000, 0],
          [0, 3000],
        ],
      );
      expect(w.fall).toBe(1);
      expect(w.walls).toEqual([]);
    });

    it('ta sama liczba boków: po indeksie, bez względu na geometrię; `null` → prostokąt `size`', () => {
      const b = {
        size: [12_000, 10_000] as [number, number],
        outline: L,
        walls: [{ side: 2, openings: [okno('a', 3000)] }],
        roof: { type: 'shed' as const, fall: 5, pitch: 1000, overhang: 0, windows: [] },
      };
      const w = przeniesOtwory(b, obrysL(15_000, 9000, 1000, 2000));
      expect(w).toEqual({
        outline: obrysL(15_000, 9000, 1000, 2000),
        size: [15_000, 9000],
        walls: [{ side: 2, openings: [okno('a', 3000)] }],
        fall: 5,
        nieprzeniesione: [],
      });
      // „L” → prostokąt: okno na ścianie wewnętrznej 2 nie ma odpowiednika.
      expect(przeniesOtwory(b, null)).toEqual({
        size: [12_000, 10_000],
        walls: [],
        fall: 3,
        nieprzeniesione: ['a'],
      });
    });

    it('otwór na nieistniejącej ścianie (dane spoza walidacji) — nieprzeniesiony', () => {
      const w = przeniesOtwory(
        { size: [12_000, 10_000], walls: [{ side: 7, openings: [okno('x', 0)] }] },
        L,
      );
      expect(w.nieprzeniesione).toEqual(['x']);
      expect(w.fall).toBeUndefined();
    });
  });
});
