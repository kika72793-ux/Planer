import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obrysL } from '@/projekt/obrys';
import { zastosuj } from '@/projekt/operacje';
import { ProjektSchemat, type Dom, type Projekt } from '@/projekt/schemat';
import { scianyDomu } from '@/projekt/sciany';
import { MIGRACJE } from '@/zapis/migracje';

// E2-11, kryterium „stary format wczytuje się z tymi samymi otworami na tych samych ścianach”,
// w wersji losowej. Położenie otworu w v6 liczymy tutaj niezależnie od kodu aplikacji:
// ściany prostokąta lokalnie — S: y = 0, E: x = w, N: y = d, W: x = 0; `at` rośnie wzdłuż
// osi lokalnej (S, N — w prawo; E, W — w górę); do działki: pos + obrót o rot/100° (CCW).

type Strona = 'S' | 'E' | 'N' | 'W';
const STRONY: Strona[] = ['S', 'E', 'N', 'W'];
/** Normalna zewnętrzna ściany w układzie lokalnym budynku (konwencja v6). */
const NORMALNA: Record<Strona, [number, number]> = {
  S: [0, -1],
  E: [1, 0],
  N: [0, 1],
  W: [-1, 0],
};

function obroc([x, y]: [number, number], rot: number): [number, number] {
  const k = (rot / 100) * (Math.PI / 180);
  return [x * Math.cos(k) - y * Math.sin(k), x * Math.sin(k) + y * Math.cos(k)];
}

/** Końce otworu v6 na działce (niezależnie od aplikacji). */
function koncePrzedV6(
  pos: [number, number],
  rot: number,
  [w, d]: [number, number],
  strona: Strona,
  at: number,
  szer: number,
): [[number, number], [number, number]] {
  const lokalnie = (t: number): [number, number] =>
    strona === 'S' ? [t, 0] : strona === 'N' ? [t, d] : strona === 'E' ? [w, t] : [0, t];
  const naDzialke = (t: number): [number, number] => {
    const [x, y] = obroc(lokalnie(t), rot);
    return [pos[0] + x, pos[1] + y];
  };
  return [naDzialke(at), naDzialke(at + szer)];
}

const wzorzec = JSON.parse(
  readFileSync(
    new URL('../../wzorcowe/stary-format-v6-sciany.planer.json', import.meta.url),
    'utf8',
  ),
) as Record<string, unknown>;

interface Wejscie {
  pos: [number, number];
  rot: number;
  size: [number, number];
  otwory: { strona: Strona; at: number; szer: number }[];
}

const wejscie: fc.Arbitrary<Wejscie> = fc
  .record({
    pos: fc.tuple(fc.integer({ min: -5000, max: 30_000 }), fc.integer({ min: -5000, max: 30_000 })),
    rot: fc.integer({ min: 0, max: 35_999 }),
    size: fc.tuple(fc.integer({ min: 2000, max: 30_000 }), fc.integer({ min: 2000, max: 30_000 })),
    // Po jednym otworze na stronę (losowo pominiętym): ułamki długości ściany.
    ulamki: fc.array(
      fc.option(
        fc.tuple(
          fc.double({ min: 0, max: 0.45, noNaN: true }),
          fc.double({ min: 0.05, max: 0.5, noNaN: true }),
        ),
        { nil: null },
      ),
      { minLength: 4, maxLength: 4 },
    ),
  })
  .map(({ pos, rot, size, ulamki }) => ({
    pos,
    rot,
    size,
    otwory: STRONY.flatMap((strona, i) => {
      const u = ulamki[i];
      if (!u) return [];
      const dl = strona === 'S' || strona === 'N' ? size[0] : size[1];
      const at = Math.floor(u[0] * dl);
      const szer = Math.max(100, Math.min(Math.floor(u[1] * dl), dl - at));
      return [{ strona, at, szer }];
    }),
  }));

function projektV6(z: Wejscie): Record<string, unknown> {
  return {
    ...wzorzec,
    objects: [
      {
        id: 'dom-1',
        type: 'house',
        pos: z.pos,
        rot: z.rot,
        size: z.size,
        height: 3000,
        roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
        walls: z.otwory.map((o, i) => ({
          side: o.strona,
          openings: [
            {
              id: `okno-${i + 1}`,
              kind: 'window',
              at: o.at,
              width: o.szer,
              height: 1000,
              sill: 900,
            },
          ],
        })),
      },
    ],
    history: [],
  };
}

describe('własność: migracja 6 → 7 prostokątnych domów (E2-11)', () => {
  it('końce każdego otworu na działce i strona geograficzna ściany jak w v6, dowolny obrót', () => {
    const z6na7 = MIGRACJE[6];
    const z7na8 = MIGRACJE[7];
    const z8na9 = MIGRACJE[8];
    const z9na10 = MIGRACJE[9];
    const z10na11 = MIGRACJE[10];
    const z11na12 = MIGRACJE[11];
    const z12na13 = MIGRACJE[12];
    const z13na14 = MIGRACJE[13];
    const z14na15 = MIGRACJE[14];
    const z15na16 = MIGRACJE[15];
    const z16na17 = MIGRACJE[16];
    const z17na18 = MIGRACJE[17];
    const z18na19 = MIGRACJE[18];
    const lancuch = [
      z6na7,
      z7na8,
      z8na9,
      z9na10,
      z10na11,
      z11na12,
      z12na13,
      z13na14,
      z14na15,
      z15na16,
      z16na17,
      z17na18,
      z18na19,
    ];
    if (lancuch.some((m) => !m)) {
      throw new Error('brak migracji 6–18');
    }
    fc.assert(
      fc.property(wejscie, (z) => {
        // 7 → 8 … 11 → 12 zmieniają tylko numer (ADR-023, ADR-028, ADR-030, ADR-033, E8-01),
        // 12 → 13 dodaje parter (ADR-039), 13 → 14 meble (ADR-040), 14 → 15 i 15 → 16 — do walidacji.
        const v8 = lancuch.reduce((d, m) => (m ? m(d) : d), projektV6(z));
        const p = ProjektSchemat.parse(v8);
        const dom = p.objects[0] as Dom;
        expect(dom.outline).toBeUndefined();
        const sciany = scianyDomu(dom);
        expect(sciany).toHaveLength(4);
        for (const [i, o] of z.otwory.entries()) {
          const id = `okno-${i + 1}`;
          const znaleziona = sciany.find((s) => s.otwory.some((x) => x.otwor.id === id));
          const naScianie = znaleziona?.otwory.find((x) => x.otwor.id === id);
          if (!znaleziona || !naScianie) throw new Error(`otwór ${id} zginął`);
          const [a, b] = koncePrzedV6(z.pos, z.rot, z.size, o.strona, o.at, o.szer);
          // Końce porównujemy jako parę bez kolejności (v7 liczy od lewego narożnika z zewnątrz).
          // Zaokrąglenie `at` do mm (do 0,5 mm na koniec) + błąd zmiennoprzecinkowy.
          const odl = (p: readonly number[], q: readonly number[]) =>
            Math.hypot((p[0] ?? 0) - (q[0] ?? 0), (p[1] ?? 0) - (q[1] ?? 0));
          const wprost = Math.max(odl(a, naScianie.od), odl(b, naScianie.do));
          const odwrotnie = Math.max(odl(a, naScianie.do), odl(b, naScianie.od));
          expect(Math.min(wprost, odwrotnie)).toBeLessThan(1.1);
          // Ta sama strona budynku: normalna ściany w v7 = obrócona normalna strony z v6.
          const [nx, ny] = obroc(NORMALNA[o.strona], z.rot);
          expect(znaleziona.normalna[0]).toBeCloseTo(nx, 6);
          expect(znaleziona.normalna[1]).toBeCloseTo(ny, 6);
          expect(naScianie.otwor.width).toBe(o.szer);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('własność: setOutline prostokąt → „L” → prostokąt (E2-11)', () => {
  const okno = (id: string, at: number, width: number) => ({
    id,
    kind: 'window' as const,
    at,
    width,
    height: 1000,
    sill: 900,
    floor: 'dom-1-parter',
  });
  const dane = fc
    .record({
      pos: fc.tuple(
        fc.integer({ min: -5000, max: 30_000 }),
        fc.integer({ min: -5000, max: 30_000 }),
      ),
      rot: fc.integer({ min: 0, max: 35_999 }),
      w: fc.integer({ min: 4000, max: 30_000 }),
      d: fc.integer({ min: 4000, max: 30_000 }),
      a: fc.double({ min: 0.1, max: 0.6, noNaN: true }),
      b: fc.double({ min: 0.1, max: 0.6, noNaN: true }),
      u: fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 4, maxLength: 4 }),
    })
    .map((r) => {
      const a = Math.max(1, Math.floor(r.a * r.w));
      const b = Math.max(1, Math.floor(r.b * r.d));
      return { ...r, a, b };
    });

  it('otwory na ścianach, które zmiana kształtu zostawia, mają stałe położenie na działce', () => {
    fc.assert(
      fc.property(dane, (r) => {
        // Ściany prostokąta (v7): 0 S, 1 E (od dołu), 2 N (od prawego), 3 W (od góry).
        // Po zmianie na „L”: 0 → 0, 1 → 1 (skrócona do d − b), 2 → 4 (at − a, gdy at ≥ a), 3 → 5.
        const wolne = (dl: number, ułamek: number, od = 0) => {
          const zakres = dl - od;
          const szer = Math.max(100, Math.floor(zakres / 4));
          const at = od + Math.floor(ułamek * (zakres - szer));
          return { at, szer };
        };
        const s0 = wolne(r.w, r.u[0] as number);
        const s1 = wolne(r.d - r.b, r.u[1] as number);
        const s2 = wolne(r.w, r.u[2] as number, r.a);
        const s3 = wolne(r.d, r.u[3] as number);
        const walls: Dom['walls'] = [
          { side: 0, openings: [okno('o0', s0.at, s0.szer)] },
          { side: 1, openings: [okno('o1', s1.at, s1.szer)] },
          { side: 2, openings: [okno('o2', s2.at, s2.szer)] },
          { side: 3, openings: [okno('o3', s3.at, s3.szer)] },
        ];
        const demo = projektDemo();
        const wejsciowy: Projekt = {
          ...demo,
          objects: [
            {
              ...(demo.objects[0] as Dom),
              pos: r.pos,
              rot: r.rot,
              size: [r.w, r.d],
              roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
              walls,
            },
          ],
        };
        const konce = (p: Projekt) =>
          Object.fromEntries(
            scianyDomu(p.objects[0] as Dom).flatMap((s) =>
              s.otwory.map((o) => [o.otwor.id, [...o.od, ...o.do]] as const),
            ),
          );
        const bliskie = (
          x: Record<string, readonly number[]>,
          y: Record<string, readonly number[]>,
        ) => {
          expect(Object.keys(x).sort()).toEqual(Object.keys(y).sort());
          for (const id of Object.keys(x)) {
            (x[id] ?? []).forEach((v, i) => {
              expect(Math.abs(v - (y[id]?.[i] ?? NaN))).toBeLessThan(0.01);
            });
          }
        };

        const wL = zastosuj(wejsciowy, {
          type: 'setOutline',
          id: 'dom-1',
          outline: obrysL(r.w, r.d, r.a, r.b),
        });
        if (!wL.ok) throw new Error(wL.blad.komunikaty.join('; '));
        const zL = wL.wartosc.projekt;
        expect(scianyDomu(zL.objects[0] as Dom)).toHaveLength(6);
        bliskie(konce(zL), konce(wejsciowy));

        const wP = zastosuj(zL, { type: 'setOutline', id: 'dom-1', outline: null });
        if (!wP.ok) throw new Error(wP.blad.komunikaty.join('; '));
        const zPowrotem = wP.wartosc.projekt.objects[0] as Dom;
        expect(zPowrotem.outline).toBeUndefined();
        expect(zPowrotem.walls).toEqual(walls);
        bliskie(konce(wP.wartosc.projekt), konce(wejsciowy));
      }),
      { numRuns: 200 },
    );
  });
});
