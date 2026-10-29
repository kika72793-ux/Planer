import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import {
  GRUBOSC_DACHU,
  polacieDachu,
  wysokoscCalkowita,
  wysokoscDachu,
  wysokoscPolaci,
  zakresWysokosciDachu,
  type ObiektZDachemIWysokoscia,
} from '@/projekt/dach';
import { projektDemo } from '@/projekt/demo';
import { obrysL } from '@/projekt/obrys';
import type { Dach, Dom } from '@/projekt/schemat';

/** tan 35°, tan 30°, tan 10° — policzone niezależnie od kodu (wartości tablicowe). */
const TAN35 = 0.7002075382097097;
const TAN30 = 0.5773502691896257;
const TAN10 = 0.17632698070846498;

const demo = (zmiany: Partial<Dom> = {}): Dom => {
  const d = projektDemo().objects[0];
  if (d?.type !== 'house') throw new Error('brak domu demo');
  return { ...structuredClone(d), ...zmiany };
};

const dach = (
  roof: Partial<Dach> & Pick<Dach, 'type'>,
  size: [number, number] = [10_000, 10_000],
  zmiany: Partial<Dom> = {},
): Dom =>
  demo({
    size,
    pos: [0, 0],
    height: 3000,
    roof: { pitch: 3000, overhang: 0, windows: [], ...roof } as Dach,
    ...zmiany,
  });

/** Równość z tolerancją względną (duże spadki dają duże wysokości). */
const blisko = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));

function zamroz<T>(x: T): T {
  if (x && typeof x === 'object') {
    for (const v of Object.values(x)) zamroz(v);
    Object.freeze(x);
  }
  return x;
}

describe('wysokości dachu — wartości policzone ręcznie (E3-02, ADR-022)', () => {
  it('dom demo: dwuspadowy 10 × 10 m, 35°, okap 0,5 m, ściany 3 m', () => {
    const d = demo();
    expect(d.height).toBe(3000);
    // Na linii ściany spadku (S, y = 0) — wysokość ścian.
    expect(polacieDachu(d).map((x) => x.spadek)).toEqual([0, 2]);
    expect(wysokoscPolaci(d, { spadek: 0 }, [2000, 0])).toBe(3000);
    expect(wysokoscPolaci(d, { spadek: 2 }, [2000, 10_000])).toBe(3000);
    expect(wysokoscPolaci(d, { spadek: 2 }, [2000, 0])).toBeCloseTo(3000 + 10_000 * TAN35, 6);
    expect(wysokoscDachu(d, [7000, 0])).toBe(3000);
    // Kalenica 3000 + 5000 · tan 35° = 6501,04; okap 3000 − 500 · tan 35° = 2649,90.
    const z = zakresWysokosciDachu(d);
    expect(z.kalenica).toBeCloseTo(3000 + 5000 * TAN35, 6);
    expect(z.kalenica).toBeCloseTo(6501.0377, 3);
    expect(z.okap).toBeCloseTo(3000 - 500 * TAN35, 6);
    expect(z.okap).toBeCloseTo(2649.8962, 3);
    // Wysokość całkowita ≈ 6,701 m (ADR-022).
    expect(GRUBOSC_DACHU).toBe(200);
    expect(wysokoscCalkowita(d)).toBeCloseTo(6701.0377, 3);
    // Punkt w 1/4 głębokości: 3000 + 2500 · tan 35°; nad okapem N (y = 10 500) jak nad S.
    expect(wysokoscDachu(d, [3000, 2500])).toBeCloseTo(3000 + 2500 * TAN35, 6);
    expect(wysokoscDachu(d, [3000, 10_500])).toBeCloseTo(3000 - 500 * TAN35, 6);
  });

  it('dwuspadowy z kalenicą wzdłuż y: połacie W i E, kalenica w x = w / 2', () => {
    const d = dach({ type: 'gable', ridge: 'y' }, [8000, 12_000]);
    expect(zakresWysokosciDachu(d).okap).toBe(3000);
    expect(zakresWysokosciDachu(d).kalenica).toBeCloseTo(3000 + 4000 * TAN30, 6);
    expect(wysokoscDachu(d, [4000, 6000])).toBeCloseTo(3000 + 4000 * TAN30, 6);
    expect(wysokoscDachu(d, [1000, 11_000])).toBeCloseTo(3000 + 1000 * TAN30, 6);
  });

  it('czterospadowy 12 × 8 m, 30°: kalenica 4 m nad linią 4 m od ścian, naroża wspólne', () => {
    const d = dach({ type: 'hip' }, [12_000, 8000]);
    const z = zakresWysokosciDachu(d);
    expect(z.okap).toBe(3000);
    expect(z.kalenica).toBeCloseTo(3000 + 4000 * TAN30, 6);
    const polacie = polacieDachu(d);
    // Końce kalenicy (4000, 4000) i (8000, 4000) — ta sama h na wszystkich połaciach,
    // które je zawierają.
    for (const p of [
      [4000, 4000],
      [8000, 4000],
    ] as Punkt[]) {
      const h = polacie
        .filter((x) => x.lokalnie.some((q) => q[0] === p[0] && q[1] === p[1]))
        .map((x) => wysokoscPolaci(d, x, p));
      expect(h).toHaveLength(3);
      for (const v of h) expect(Math.abs(v - (3000 + 4000 * TAN30))).toBeLessThanOrEqual(1e-6);
    }
    // Na linii ściany W (x = 0) — wysokość ścian, na połaci W punkt (1000, 4000).
    expect(wysokoscDachu(d, [0, 3000])).toBe(3000);
    expect(wysokoscDachu(d, [1000, 4000])).toBeCloseTo(3000 + 1000 * TAN30, 6);
  });

  it('czterospadowy z okapem: okap niżej o overhang · tan, kalenica bez zmian', () => {
    const d = dach({ type: 'hip', overhang: 500 }, [12_000, 8000]);
    const z = zakresWysokosciDachu(d);
    expect(z.okap).toBeCloseTo(3000 - 500 * TAN30, 6);
    expect(z.kalenica).toBeCloseTo(3000 + 4000 * TAN30, 6);
  });

  it('namiotowy 10 × 10 m: wierzchołek (5000, 5000) wspólny dla czterech trójkątów', () => {
    const d = dach({ type: 'hip' });
    const szczyt: Punkt = [5000, 5000];
    for (const x of polacieDachu(d)) {
      expect(Math.abs(wysokoscPolaci(d, x, szczyt) - (3000 + 5000 * TAN30))).toBeLessThanOrEqual(
        1e-6,
      );
    }
    expect(zakresWysokosciDachu(d).kalenica).toBeCloseTo(3000 + 5000 * TAN30, 6);
  });

  it('jednospadowy „L”: h liniowo od prostej ściany spadku, okap ujemny d', () => {
    const outline = obrysL(12_000, 10_000, 5000, 4000);
    const L = (fall: number) =>
      dach({ type: 'shed', fall, pitch: 1000, overhang: 500 } as Dach, [12_000, 10_000], {
        outline,
        walls: [],
      });
    // Spadek na S (y = 0): h = 3000 + y · tan 10°.
    const s = L(0);
    expect(wysokoscDachu(s, [2000, 7000])).toBeCloseTo(3000 + 7000 * TAN10, 6);
    expect(wysokoscDachu(s, [9000, 0])).toBe(3000);
    expect(zakresWysokosciDachu(s).okap).toBeCloseTo(3000 - 500 * TAN10, 6);
    expect(zakresWysokosciDachu(s).kalenica).toBeCloseTo(3000 + 10_500 * TAN10, 6);
    // Spadek na E (ściana 1, x = 12 000): h = 3000 + (12 000 − x) · tan 10°.
    const e = L(1);
    expect(wysokoscDachu(e, [2000, 7000])).toBeCloseTo(3000 + 10_000 * TAN10, 6);
    expect(wysokoscDachu(e, [12_000, 3000])).toBe(3000);
    expect(zakresWysokosciDachu(e).kalenica).toBeCloseTo(3000 + 12_500 * TAN10, 6);
  });

  it('płaski (także z pitch > 0) i dwuspadowy z pitch 0 — wszędzie height', () => {
    for (const d of [
      dach({ type: 'flat', overhang: 400 }),
      dach({ type: 'gable', ridge: 'x', pitch: 0, overhang: 400 }),
      dach({ type: 'hip', pitch: 0 }),
      dach({ type: 'shed', fall: 2, pitch: 0 } as Dach),
    ]) {
      expect(zakresWysokosciDachu(d)).toEqual({ okap: 3000, kalenica: 3000 });
      expect(wysokoscDachu(d, [1234, 5678])).toBe(3000);
      expect(wysokoscCalkowita(d)).toBe(3000 + GRUBOSC_DACHU);
      for (const x of polacieDachu(d)) expect(wysokoscPolaci(d, x, [-400, 9000])).toBe(3000);
    }
  });

  it('wysokość całkowita obiektu bez dachu (ogrodzenie) = height', () => {
    expect(wysokoscCalkowita({ height: 1500 })).toBe(1500);
  });

  it('wiata i altana z projektu (bez `outline`) liczą się jak budynek', () => {
    const wiata: ObiektZDachemIWysokoscia = {
      id: 'wiata-1',
      pos: [100, 200],
      rot: 4500,
      size: [3000, 5000],
      height: 2400,
      roof: { type: 'shed', fall: 3, pitch: 1000, overhang: 300, windows: [] },
    };
    // Spadek na W (x = 0): kalenica nad x = 3300, okap x = −300.
    expect(zakresWysokosciDachu(wiata).kalenica).toBeCloseTo(2400 + 3300 * TAN10, 6);
    expect(zakresWysokosciDachu(wiata).okap).toBeCloseTo(2400 - 300 * TAN10, 6);
  });

  it('obrót i położenie nie zmieniają wysokości', () => {
    for (const roof of [
      { type: 'gable', ridge: 'x' },
      { type: 'hip', overhang: 300 },
      { type: 'shed', fall: 1 },
    ] as Dach[]) {
      const a = dach(roof, [9000, 7000]);
      const b = dach(roof, [9000, 7000], { rot: 3000, pos: [12_345, 6789] });
      expect(zakresWysokosciDachu(b)).toEqual(zakresWysokosciDachu(a));
      expect(wysokoscDachu(b, [2500, 3100])).toBe(wysokoscDachu(a, [2500, 3100]));
      expect(wysokoscCalkowita(b)).toBe(wysokoscCalkowita(a));
    }
  });

  it('zamrożony obiekt — funkcje go nie zmieniają', () => {
    const d = zamroz(demo({ roof: { type: 'hip', pitch: 2500, overhang: 500, windows: [] } }));
    const kopia = structuredClone(d);
    expect(() => {
      zakresWysokosciDachu(d);
      wysokoscCalkowita(d);
      wysokoscDachu(d, [1, 2]);
      for (const x of polacieDachu(d)) wysokoscPolaci(d, x, [3, 4]);
    }).not.toThrow();
    expect(d).toEqual(kopia);
  });
});

describe('wysokości dachu — własności', () => {
  const wymiar = fc.integer({ min: 1000, max: 30_000 });
  const pitch = fc.integer({ min: 0, max: 8999 });
  const overhang = fc.integer({ min: 0, max: 1500 });
  const height = fc.integer({ min: 1, max: 12_000 });
  const ulamek = fc.double({ min: 0, max: 1, noNaN: true });

  it('dwuspadowy: na kalenicy wysokość = maksimum zakresu, wszędzie ≤ kalenica', () => {
    fc.assert(
      fc.property(
        wymiar,
        wymiar,
        pitch,
        overhang,
        height,
        fc.constantFrom('x', 'y'),
        ulamek,
        ulamek,
        (w, g, k, o, h, ridge, u, v) => {
          const d = dach({ type: 'gable', ridge, pitch: k, overhang: o } as Dach, [w, g], {
            height: h,
          });
          const { okap, kalenica } = zakresWysokosciDachu(d);
          const naKalenicy: Punkt =
            ridge === 'x' ? [-o + u * (w + 2 * o), g / 2] : [w / 2, -o + u * (g + 2 * o)];
          expect(blisko(wysokoscDachu(d, naKalenicy), kalenica)).toBe(true);
          const p: Punkt = [-o + u * (w + 2 * o), -o + v * (g + 2 * o)];
          const hp = wysokoscDachu(d, p);
          expect(hp).toBeLessThanOrEqual(kalenica + 1e-6 * Math.max(1, kalenica));
          expect(hp).toBeGreaterThanOrEqual(okap - 1e-6 * Math.max(1, Math.abs(okap)));
        },
      ),
    );
  });

  it('dwuspadowy: symetria względem kalenicy', () => {
    fc.assert(
      fc.property(
        wymiar,
        wymiar,
        pitch,
        overhang,
        fc.constantFrom('x', 'y'),
        ulamek,
        ulamek,
        (w, g, k, o, ridge, u, v) => {
          const d = dach({ type: 'gable', ridge, pitch: k, overhang: o } as Dach, [w, g]);
          const x = -o + u * (w + 2 * o);
          const y = -o + v * (g + 2 * o);
          const odbity: Punkt = ridge === 'x' ? [x, g - y] : [w - x, y];
          expect(blisko(wysokoscDachu(d, [x, y]), wysokoscDachu(d, odbity))).toBe(true);
        },
      ),
    );
  });

  it('czterospadowy: ciągłość na granicach połaci, height na liniach ścian', () => {
    fc.assert(
      fc.property(wymiar, wymiar, pitch, overhang, height, ulamek, (w, g, k, o, h, u) => {
        const d = dach({ type: 'hip', pitch: k, overhang: o }, [w, g], { height: h });
        const polacie = polacieDachu(d);
        // Krawędź wspólna dwóch połaci (kalenica, naroże): punkt pośredni ma tę samą h na obu.
        for (const [i, a] of polacie.entries()) {
          for (const b of polacie.slice(i + 1)) {
            const wspolne = a.lokalnie.filter((p) =>
              b.lokalnie.some((q) => q[0] === p[0] && q[1] === p[1]),
            );
            for (const p of wspolne) {
              expect(blisko(wysokoscPolaci(d, a, p), wysokoscPolaci(d, b, p))).toBe(true);
            }
            if (wspolne.length === 2) {
              const [p, q] = wspolne as [Punkt, Punkt];
              const m: Punkt = [p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])];
              expect(blisko(wysokoscPolaci(d, a, m), wysokoscPolaci(d, b, m))).toBe(true);
              expect(blisko(wysokoscDachu(d, m), wysokoscPolaci(d, a, m))).toBe(true);
            }
          }
        }
        // Linie ścian (obwód obrysu) — dokładnie height.
        for (const p of [
          [u * w, 0],
          [w, u * g],
          [u * w, g],
          [0, u * g],
        ] as Punkt[]) {
          expect(blisko(wysokoscDachu(d, p), h)).toBe(true);
        }
        expect(blisko(wysokoscCalkowita(d), zakresWysokosciDachu(d).kalenica + GRUBOSC_DACHU)).toBe(
          true,
        );
      }),
    );
  });
});
