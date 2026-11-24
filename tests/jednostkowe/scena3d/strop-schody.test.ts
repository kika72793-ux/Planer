import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { siatkaObiektu } from '@/scena3d/modele';
import { krawedzieOtwarte, obiekt, trojkaty } from './pomocnicze-modele';

/*
 * E13-03d: strop z otworem schodów (różnica obrysu wewnętrznego i rzutu schodów) jest zamkniętą bryłą dla
 * dowolnych schodów — także dotykających obrysu wewnętrznego i wychodzących poza dom (losowe położenie
 * i obrót). Dom bez dachu spadzistego i bez otworów: liczy się wyłącznie część `stropy` (i `schody`).
 */

const SRODEK: [number, number] = [20000, 25000];

const schody = fc.record({
  kind: fc.constantFrom('straight', 'l', 'winder'),
  width: fc.integer({ min: 600, max: 1200 }),
  risers: fc.integer({ min: 3, max: 16 }),
  going: fc.integer({ min: 200, max: 350 }),
  turn: fc.constantFrom('left', 'right'),
  podzial: fc.integer({ min: 0, max: 100 }),
  // Położenie także tuż przy ścianie wewnętrznej (400) i poza domem.
  pos: fc.tuple(
    fc.oneof(fc.integer({ min: -1500, max: 9000 }), fc.integer({ min: 395, max: 405 })),
    fc.oneof(fc.integer({ min: -1500, max: 9000 }), fc.integer({ min: 395, max: 405 })),
  ),
  rot: fc.oneof(fc.integer({ min: 0, max: 35999 }), fc.constantFrom(0, 9000, 18000, 27000)),
});

const dom = fc.record({
  w: fc.integer({ min: 3000, max: 10000 }),
  d: fc.integer({ min: 3000, max: 10000 }),
  rot: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 35999 })),
  slab: fc.constantFrom(1, 20, 250),
  schody: fc.array(schody, { minLength: 1, maxLength: 3 }),
});

const zbuduj = (r: { w: number; d: number; rot: number; slab: number; schody: unknown[] }) =>
  obiekt({
    id: 'dom-1',
    type: 'house',
    pos: [0, 0],
    rot: r.rot,
    size: [r.w, r.d],
    height: 3800 + r.slab,
    roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
    walls: [],
    pietra: [
      { wysokosc: 2000, strop: r.slab },
      { wysokosc: 1800, strop: 0 },
    ],
    schody: r.schody,
  });

describe('własność: strop z otworem schodów', () => {
  it('strop i stopnie są zamkniętymi bryłami, bez NaN', () => {
    fc.assert(
      fc.property(dom, (r) => {
        const s = siatkaObiektu(zbuduj(r), SRODEK);
        expect(s.pozycje.every(Number.isFinite)).toBe(true);
        expect(krawedzieOtwarte(trojkaty(s, 'stropy'))).toEqual([]);
        // Stopnie różnych schodów mogą się pokrywać (te same krawędzie dwa razy) — zamkniętość tylko dla jednych.
        if (r.schody.length === 1) expect(krawedzieOtwarte(trojkaty(s, 'schody'))).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it('regresja: dom 4000 × 6905, schody proste 600 mm w (3093, 6505) obrócone o 237,77°', () => {
    const s = siatkaObiektu(
      zbuduj({
        w: 4000,
        d: 6905,
        rot: 0,
        slab: 20,
        schody: [
          {
            kind: 'straight',
            width: 600,
            risers: 3,
            going: 200,
            turn: 'left',
            podzial: 0,
            pos: [3093, 6505],
            rot: 23777,
          },
        ],
      }),
      SRODEK,
    );
    expect(krawedzieOtwarte(trojkaty(s, 'stropy'))).toEqual([]);
  });
});
