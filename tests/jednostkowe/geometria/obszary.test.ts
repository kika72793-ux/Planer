import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { odsunDoWnetrza, roznicaWielokatow } from '@/geometria/obszary';
import { poleObszaru } from '@/geometria/strefy';
import { naUkladDzialki, naUkladLokalny } from '@/geometria/ukladLokalny';
import { liniaWewnetrzna, pole, polozeniePunktu, type Wielokat } from '@/geometria/wielokat';
import type { Punkt } from '@/geometria/odcinki';

const L: Wielokat = [
  [0, 0],
  [12000, 0],
  [12000, 5000],
  [6000, 5000],
  [6000, 9000],
  [0, 9000],
];
const calkowite = (o: Wielokat[][]) =>
  o.every((g) => g.every((w) => w.every((p) => Number.isInteger(p[0]) && Number.isInteger(p[1]))));

describe('roznicaWielokatow', () => {
  it('odejmuje pas od prostokąta i dzieli go na dwa obszary', () => {
    const wynik = roznicaWielokatow(
      [
        [0, 0],
        [1000, 0],
        [1000, 500],
        [0, 500],
      ],
      [
        [
          [400, -10],
          [600, -10],
          [600, 510],
          [400, 510],
        ],
      ],
    );
    expect(wynik).toHaveLength(2);
    expect(poleObszaru(wynik)).toBe(1000 * 500 - 200 * 500);
  });

  it('pierścień daje obszar z otworem', () => {
    const wynik = roznicaWielokatow(
      [
        [0, 0],
        [1000, 0],
        [1000, 1000],
        [0, 1000],
      ],
      [
        [
          [300, 300],
          [700, 300],
          [700, 700],
          [300, 700],
        ],
      ],
    );
    expect(wynik).toHaveLength(1);
    expect(wynik[0]).toHaveLength(2);
    expect(poleObszaru(wynik)).toBe(1_000_000 - 160_000);
  });

  it('nakładające się odejmowane o przeciwnym obiegu się nie znoszą', () => {
    const a: Wielokat = [
      [0, 0],
      [400, 0],
      [400, 400],
      [0, 400],
    ];
    const b: Wielokat = [
      [200, 200],
      [200, 600],
      [600, 600],
      [600, 200],
    ]; // obieg zgodny z zegarem
    const wynik = roznicaWielokatow(
      [
        [0, 0],
        [1000, 0],
        [1000, 1000],
        [0, 1000],
      ],
      [a, b],
    );
    expect(poleObszaru(wynik)).toBe(1_000_000 - (160_000 + 160_000 - 40_000));
  });

  it('bez odejmowanych zwraca wejście; wszystko odjęte — pusty obszar', () => {
    const k: Wielokat = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    expect(poleObszaru(roznicaWielokatow(k, []))).toBe(100);
    expect(
      roznicaWielokatow(k, [
        [
          [-5, -5],
          [20, -5],
          [20, 20],
          [-5, 20],
        ],
      ]),
    ).toEqual([]);
  });

  it('właściwość: pole różnicy ≤ pole wejścia, wynik w mm całkowitych', () => {
    const liczba = fc.integer({ min: -2000, max: 12000 });
    const prostokat = fc
      .tuple(liczba, liczba, fc.integer({ min: 1, max: 5000 }), fc.integer({ min: 1, max: 5000 }))
      .map(([x, y, w, h]): Wielokat => [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ]);
    fc.assert(
      fc.property(fc.array(prostokat, { maxLength: 6 }), (odejmowane) => {
        const wynik = roznicaWielokatow(L, odejmowane);
        expect(poleObszaru(wynik)).toBeLessThanOrEqual(pole(L) + 1e-9);
        expect(calkowite(wynik)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});

describe('odsunDoWnetrza', () => {
  it('obrys L bez szczelin: pole = pole wejścia − pas ścian (ostre narożniki)', () => {
    const wynik = odsunDoWnetrza(L, 400);
    expect(wynik).toHaveLength(1);
    // 11200 × 4200 + 5200 × 4000
    expect(poleObszaru(wynik)).toBe(47_040_000 + 20_800_000);
    expect(calkowite(wynik)).toBe(true);
  });

  it('zgadza się z liniaWewnetrzna dla boków równoległych do osi', () => {
    const wewn = liniaWewnetrzna(L, 400) as Punkt[];
    expect(pole(wewn)).toBe(poleObszaru(odsunDoWnetrza(L, 400)));
  });

  it('obrys obrócony o 45° jest odsunięty bez szczelin (jedno pole, pole ≈ idealne)', () => {
    const pos: Punkt = [20000, 20000];
    const obrocony = L.map((p) => naUkladDzialki(p, pos, 4500));
    const wynik = odsunDoWnetrza(obrocony, 400);
    expect(wynik).toHaveLength(1);
    expect(wynik[0]).toHaveLength(1);
    // Narożniki zaokrąglone do mm: błąd pola ≤ obwód × 1 mm.
    expect(Math.abs(poleObszaru(wynik) - 67_840_000)).toBeLessThan(40_000);
    for (const p of wynik[0]?.[0] ?? []) {
      expect(polozeniePunktu(p, obrocony)).toBe('wewnatrz');
    }
  });

  it('wąskie skrzydło znika, d = 0 zwraca obrys, niepoprawne d to błąd', () => {
    expect(
      odsunDoWnetrza(
        [
          [0, 0],
          [600, 0],
          [600, 5000],
          [0, 5000],
        ],
        400,
      ),
    ).toEqual([]);
    expect(poleObszaru(odsunDoWnetrza(L, 0))).toBe(pole(L));
    expect(() => odsunDoWnetrza(L, -1)).toThrow(RangeError);
    expect(() => odsunDoWnetrza(L, Number.NaN)).toThrow(RangeError);
  });

  it('właściwość: pole po odsunięciu prostokąta ≤ pola wejścia', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 500, max: 20000 }),
        fc.integer({ min: 500, max: 20000 }),
        fc.integer({ min: 0, max: 800 }),
        (w, h, d) => {
          const wynik = odsunDoWnetrza(
            [
              [0, 0],
              [w, 0],
              [w, h],
              [0, h],
            ],
            d,
          );
          expect(poleObszaru(wynik)).toBeLessThanOrEqual(w * h);
          expect(calkowite(wynik)).toBe(true);
        },
      ),
    );
  });
});

describe('układ lokalny ↔ działka', () => {
  it('obrót o 90° jest dokładny', () => {
    expect(naUkladDzialki([1000, 0], [500, 500], 9000)).toEqual([500, 1500]);
    expect(naUkladLokalny([500, 1500], [500, 500], 9000)).toEqual([1000, 0]);
  });

  it('nie zwraca ujemnego zera', () => {
    const [x, y] = naUkladLokalny([0, 0], [0, 0], 0);
    expect(Object.is(x, 0) && Object.is(y, 0)).toBe(true);
  });

  it('właściwość: tam i z powrotem różni się najwyżej o 1 mm', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 30000 }),
        fc.integer({ min: 0, max: 30000 }),
        fc.integer({ min: 0, max: 35999 }),
        (x, y, rot) => {
          const pos: Punkt = [12345, 6789];
          const wrot = naUkladLokalny(naUkladDzialki([x, y], pos, rot), pos, rot);
          expect(Math.abs(wrot[0] - x)).toBeLessThanOrEqual(1);
          expect(Math.abs(wrot[1] - y)).toBeLessThanOrEqual(1);
        },
      ),
    );
  });
});

describe('liniaWewnetrzna', () => {
  it('wąskie skrzydło i zbyt gruba ściana dają null', () => {
    expect(
      liniaWewnetrzna(
        [
          [0, 0],
          [600, 0],
          [600, 5000],
          [0, 5000],
        ],
        400,
      ),
    ).toBeNull();
    expect(
      liniaWewnetrzna(
        [
          [0, 0],
          [1000, 0],
          [1000, 1000],
          [0, 1000],
        ],
        400,
      ),
    ).not.toBeNull();
  });
});
