import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { pole, polozeniePunktu, prostokat } from '@/geometria/wielokat';
import { czescWspolnaWypuklych, kolizjaWypuklych, punktWewnetrzny } from '@/geometria/wypukle';

// E15-01b (ADR-040): kolizje wypukłych rzutów mebli (SAT) i punkt wewnętrzny.

const kwadrat = (x: number, y: number, a: number): Punkt[] => prostokat([x, y], [a, a], 0);

describe('kolizjaWypuklych (SAT)', () => {
  it('nachodzące prostokąty: kolizja i pole części wspólnej policzone ręcznie', () => {
    // [0,1000]² i [600,1600]×[400,1400] → 400 × 600 = 240 000 mm².
    const w = kolizjaWypuklych(kwadrat(0, 0, 1000), kwadrat(600, 400, 1000));
    expect(w.koliduje).toBe(true);
    expect(w.pole).toBeCloseTo(240_000, 6);
  });

  it('styk krawędzią albo wierzchołkiem — brak kolizji; rozłączne — brak', () => {
    expect(kolizjaWypuklych(kwadrat(0, 0, 1000), kwadrat(1000, 0, 1000))).toEqual({
      koliduje: false,
      pole: 0,
    });
    expect(kolizjaWypuklych(kwadrat(0, 0, 1000), kwadrat(1000, 1000, 500)).koliduje).toBe(false);
    expect(kolizjaWypuklych(kwadrat(0, 0, 1000), kwadrat(3000, 0, 1000)).koliduje).toBe(false);
    // Kwadrat obrócony o 45° (romb) — lewy wierzchołek pos + (−707,1; 707,1) = (1000, 500)
    // dotyka boku x = 1000 kwadratu.
    const h = 500 * Math.SQRT2;
    const romb = prostokat([1000 + h, 500 - h], [1000, 1000], 4500);
    expect(romb[3]?.[0]).toBeCloseTo(1000, 9);
    expect(romb[3]?.[1]).toBeCloseTo(500, 9);
    expect(kolizjaWypuklych(kwadrat(0, 0, 1000), romb).koliduje).toBe(false);
    const wsuniety = prostokat([1000 + h - 10, 500 - h], [1000, 1000], 4500);
    expect(kolizjaWypuklych(kwadrat(0, 0, 1000), wsuniety).koliduje).toBe(true);
  });

  it('jeden w drugim: pole mniejszego; obrót 45° na środku: pole ośmiokąta', () => {
    expect(kolizjaWypuklych(kwadrat(0, 0, 3000), kwadrat(1000, 1000, 500)).pole).toBeCloseTo(
      250_000,
      6,
    );
    // Kwadrat 1000 i ten sam obrócony o 45° wokół środka: ośmiokąt foremny o polu
    // a² · 2(√2 − 1) = 828 427,12 mm² (a = 1000).
    const r = 500 * Math.SQRT2;
    const obrocony: Punkt[] = [0, 1, 2, 3].map((k) => [
      500 + r * Math.cos((Math.PI / 2) * k),
      500 + r * Math.sin((Math.PI / 2) * k),
    ]);
    const w = kolizjaWypuklych(kwadrat(0, 0, 1000), obrocony);
    expect(w.koliduje).toBe(true);
    expect(w.pole).toBeCloseTo(1_000_000 * 2 * (Math.SQRT2 - 1), 3);
  });

  it('obieg zgodny z zegarem i wielokąt zdegenerowany', () => {
    const zgodnie = [...kwadrat(500, 0, 1000)].reverse();
    expect(kolizjaWypuklych(kwadrat(0, 0, 1000), zgodnie).pole).toBeCloseTo(500_000, 6);
    expect(
      kolizjaWypuklych(kwadrat(0, 0, 1000), [
        [0, 0],
        [10, 10],
      ]).koliduje,
    ).toBe(false);
    // Bok zerowej długości jest pomijany przy szukaniu osi.
    const zPowtorzonym: Punkt[] = [
      [0, 0],
      [0, 0],
      [1000, 0],
      [1000, 1000],
      [0, 1000],
    ];
    expect(kolizjaWypuklych(zPowtorzonym, kwadrat(500, 500, 1000)).pole).toBeCloseTo(250_000, 6);
  });

  it('część wspólna rozłącznych — pusta', () => {
    expect(czescWspolnaWypuklych(kwadrat(0, 0, 100), kwadrat(500, 500, 100))).toEqual([]);
  });

  const prostokatLosowy = fc
    .record({
      x: fc.integer({ min: -5000, max: 5000 }),
      y: fc.integer({ min: -5000, max: 5000 }),
      w: fc.integer({ min: 50, max: 4000 }),
      d: fc.integer({ min: 50, max: 4000 }),
      rot: fc.integer({ min: 0, max: 35_999 }),
    })
    .map((r) => prostokat([r.x, r.y], [r.w, r.d], r.rot));

  it('własność: symetria (kolizja i pole), pole ≤ mniejszego z pól', () => {
    fc.assert(
      fc.property(prostokatLosowy, prostokatLosowy, (a, b) => {
        const ab = kolizjaWypuklych(a, b);
        const ba = kolizjaWypuklych(b, a);
        expect(ab.koliduje).toBe(ba.koliduje);
        expect(ab.pole).toBeCloseTo(ba.pole, 3);
        expect(ab.pole).toBeLessThanOrEqual(Math.min(pole(a), pole(b)) + 1e-3);
        if (!ab.koliduje) expect(ab.pole).toBe(0);
      }),
      { numRuns: 300 },
    );
  });

  it('własność: prostokąty stykające się krawędzią (dowolny obrót wspólny) — brak kolizji', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 35_999 }),
        fc.integer({ min: 50, max: 4000 }),
        fc.integer({ min: 50, max: 4000 }),
        fc.integer({ min: 50, max: 4000 }),
        fc.integer({ min: -2000, max: 2000 }),
        (rot, w1, w2, d, przesuniecie) => {
          // Drugi prostokąt w układzie pierwszego: x od w1 (wspólna krawędź x = w1).
          const a = prostokat([0, 0], [w1, d], rot);
          const naroznik = prostokat([0, 0], [w1, przesuniecie], rot)[2] as Punkt;
          const b = prostokat(naroznik, [w2, d], rot);
          expect(kolizjaWypuklych(a, b).koliduje).toBe(false);
          // Ten sam prostokąt cofnięty o 1 mm — koliduje.
          const zakladka = prostokat([0, 0], [w1 - 1, przesuniecie], rot)[2] as Punkt;
          const c = prostokat(zakladka, [w2, d], rot);
          expect(kolizjaWypuklych(a, c).koliduje).toBe(Math.abs(przesuniecie) < d);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('punktWewnetrzny', () => {
  it('wypukły — środek ciężkości wierzchołków', () => {
    expect(punktWewnetrzny(kwadrat(0, 0, 1000))).toEqual([500, 500]);
  });

  it('„C” — środek poza wielokątem, punkt z prostej poziomej leży we wnętrzu', () => {
    const c: Punkt[] = [
      [0, 0],
      [3000, 0],
      [3000, 1000],
      [1000, 1000],
      [1000, 2000],
      [3000, 2000],
      [3000, 3000],
      [0, 3000],
    ];
    const p = punktWewnetrzny(c);
    if (!p) throw new Error('brak punktu');
    expect(polozeniePunktu(p, c)).toBe('wewnatrz');
  });

  it('zdegenerowany — null', () => {
    expect(punktWewnetrzny([])).toBeNull();
    expect(
      punktWewnetrzny([
        [0, 0],
        [1000, 0],
        [2000, 0],
      ]),
    ).toBeNull();
  });

  it('własność: losowy wielokąt gwiaździsty (prosty) — punkt zawsze we wnętrzu', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 200, max: 5000 }), { minLength: 3, maxLength: 12 }),
        (promienie) => {
          const n = promienie.length;
          const w: Punkt[] = promienie.map((r, i) => [
            Math.round(r * Math.cos((2 * Math.PI * i) / n)),
            Math.round(r * Math.sin((2 * Math.PI * i) / n)),
          ]);
          const p = punktWewnetrzny(w);
          if (pole(w) === 0) return;
          if (!p) throw new Error('brak punktu');
          expect(polozeniePunktu(p, w)).toBe('wewnatrz');
        },
      ),
      { numRuns: 300 },
    );
  });
});
