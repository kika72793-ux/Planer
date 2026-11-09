import { ObiektSchemat, type Obiekt } from '@/projekt/schemat';
import type { NazwaCzesci, SiatkaObiektu } from '@/scena3d/siatka';

/** Kondygnacja ponad parterem (albo strop parteru) generowana losowo: wysokość w świetle i grubość stropu. */
export interface PietroLosowe {
  wysokosc: number;
  strop: number;
}

/** Losowe schody parteru (E13-03d): `podzial` → `split` = 1 + podzial mod (risers − 1) dla schodów ze skrętem. */
export interface SchodyLosowe {
  kind: 'straight' | 'l' | 'winder';
  width: number;
  risers: number;
  going: number;
  turn: 'left' | 'right';
  podzial: number;
  pos: [number, number];
  rot: number;
}

/**
 * Dom w formacie schematu 13 (ADR-039; od 14 kondygnacje z pustym `furniture`, ADR-040):
 * uzupełnia brakujące `wallThickness`, `floors` (jeden parter o wysokości w świetle = `height`,
 * strop 0) i `floor` w otworach ścian.
 * Pola podane jawnie zostają bez zmian; nie-domy przechodzą bez zmian.
 *
 * Pole `pietra` (tylko w danych wejściowych, nie trafia do domu) = losowe kondygnacje: parter dostaje
 * `height` z danych i strop z `pietra[0].strop`, kolejne piętra — wysokość i strop z `pietra[k]`;
 * `height` domu to suma (wysokość + strop) tych kondygnacji, a otwory bez `floor` rozdzielane są po
 * kolei na kondygnacje (`sill` liczony od posadzki jej kondygnacji).
 * Pole `schody` (lista `SchodyLosowe`) trafia na parter, o ile dom ma więcej niż jedną kondygnację;
 * `skrzydla: true` daje drzwiom zawiasy i kierunek otwierania (na przemian start/end, in/out).
 */
export function dom13(dane: unknown): unknown {
  if (typeof dane !== 'object' || dane === null) return dane;
  const {
    pietra: pietraWejscia,
    schody: schodyWejscia,
    skrzydla,
    ...d
  } = dane as Record<string, unknown>;
  if (d['type'] !== 'house') return dane;
  const pietra = (Array.isArray(pietraWejscia) ? pietraWejscia : []) as PietroLosowe[];
  const wys = typeof d['height'] === 'number' ? d['height'] : 2700;
  const idParteru = 'parter';
  const kondygnacje = [
    {
      id: idParteru,
      name: 'Parter',
      kind: 'ground',
      height: Math.min(6000, Math.max(1800, wys)),
      slab: pietra[0]?.strop ?? 0,
      rooms: [],
      stairs:
        pietra.length > 1 && Array.isArray(schodyWejscia)
          ? (schodyWejscia as SchodyLosowe[]).map((x, k) => ({
              id: `schody-${k + 1}`,
              pos: x.pos,
              rot: x.rot,
              kind: x.kind,
              width: x.width,
              risers: x.risers,
              going: x.going,
              ...(x.kind === 'straight'
                ? {}
                : { turn: x.turn, split: 1 + (x.podzial % (x.risers - 1)) }),
            }))
          : [],
      furniture: [],
    },
    ...pietra.slice(1).map((p, k) => ({
      id: `pietro-${k + 1}`,
      name: `Piętro ${k + 1}`,
      kind: 'upper',
      height: p.wysokosc,
      slab: p.strop,
      rooms: [],
      stairs: [],
      furniture: [],
    })),
  ];
  let numerOtworu = 0;
  const sciany = Array.isArray(d['walls'])
    ? d['walls'].map((w: unknown) => {
        if (typeof w !== 'object' || w === null) return w;
        const sc = w as Record<string, unknown>;
        if (!Array.isArray(sc['openings'])) return w;
        return {
          ...sc,
          openings: sc['openings'].map((o: unknown) =>
            typeof o === 'object' && o !== null && !('floor' in o)
              ? {
                  ...(o as object),
                  floor: (kondygnacje[numerOtworu++ % kondygnacje.length] ?? kondygnacje[0])?.id,
                  ...(skrzydla === true && (o as { kind?: string }).kind === 'door'
                    ? {
                        hinge: numerOtworu % 2 === 0 ? 'start' : 'end',
                        swing: numerOtworu % 3 === 0 ? 'in' : 'out',
                      }
                    : {}),
                }
              : o,
          ),
        };
      })
    : d['walls'];
  const wysokoscDomu =
    pietra.length > 0 ? kondygnacje.reduce((suma, f) => suma + f.height + f.slab, 0) : undefined;
  return {
    wallThickness: 400,
    floors: kondygnacje,
    ...d,
    ...(wysokoscDomu !== undefined && !('floors' in d) ? { height: wysokoscDomu } : {}),
    walls: sciany,
  };
}

/** Obiekt przepuszczony przez schemat: fixture jest poprawnym obiektem projektu. */
export function obiekt(dane: unknown): Obiekt {
  return ObiektSchemat.parse(dom13(dane));
}

type V = [number, number, number];

/** Trójkąty części (albo całej siatki) jako trzy wierzchołki w metrach. */
export function trojkaty(s: SiatkaObiektu, czesc?: NazwaCzesci): [V, V, V][] {
  const wynik: [V, V, V][] = [];
  for (const c of s.czesci) {
    if (czesc && c.nazwa !== czesc) continue;
    for (let t = c.od; t < c.od + c.liczba; t++) {
      const w = (i: number): V => [
        s.pozycje[t * 9 + i * 3] as number,
        s.pozycje[t * 9 + i * 3 + 1] as number,
        s.pozycje[t * 9 + i * 3 + 2] as number,
      ];
      wynik.push([w(0), w(1), w(2)]);
    }
  }
  return wynik;
}

/**
 * Krawędzie, które nie leżą w dokładnie dwóch trójkątach: wierzchołki spawane do `tol`
 * metrów, krawędzie na wysokości 0 (spód na terenie) pomijamy.
 */
export function krawedzieOtwarte(tr: readonly [V, V, V][], tol = 1e-5): string[] {
  const klucz = (v: V) => v.map((x) => Math.round(x / tol)).join(',');
  const licznik = new Map<string, number>();
  for (const [a, b, c] of tr) {
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as [V, V][]) {
      if (Math.abs(p[1]) < tol && Math.abs(q[1]) < tol) continue;
      const [kp, kq] = [klucz(p), klucz(q)];
      // W zamkniętej, jednolicie zorientowanej siatce każda krawędź jest raz w każdym kierunku.
      const k = kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
      const znak = kp < kq ? 1 : 1000;
      licznik.set(k, (licznik.get(k) ?? 0) + znak);
    }
  }
  return [...licznik].filter(([, n]) => n !== 1001).map(([k, n]) => `${k} ×${n}`);
}

/** Dom jak w projekcie demo (dwuspadowy 10 × 10 m, 35°, okap 0,5 m, ściany 3 m) z nadpisaniami. */
export function dom(nad: Record<string, unknown> = {}): Obiekt {
  return obiekt({
    id: 'dom-1',
    type: 'house',
    pos: [5400, 12000],
    rot: 0,
    size: [10000, 10000],
    height: 3000,
    roof: { type: 'gable', ridge: 'x', pitch: 3500, overhang: 500, windows: [] },
    walls: [],
    ...nad,
  });
}

export const BEZ_OKIEN = (typ: string, reszta: Record<string, unknown> = {}) => ({
  type: typ,
  pitch: 0,
  overhang: 0,
  windows: [],
  ...reszta,
});

/** Objętość (m³) zorientowanej siatki zamkniętej (spód na y = 0 nie wnosi wkładu). */
export function objetosc(tr: readonly [V, V, V][]): number {
  let suma = 0;
  for (const [a, b, c] of tr) {
    suma +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) -
        a[1] * (b[0] * c[2] - b[2] * c[0]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6;
  }
  return suma;
}

/** Odległość (w jednostkach `d`) do najbliższego trafionego trójkąta (Möller–Trumbore) albo null. */
export function promienOdleglosc(tr: readonly [V, V, V][], o: V, d: V): number | null {
  const odejmij = (p: V, q: V): V => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const iloczyn = (p: V, q: V): V => [
    p[1] * q[2] - p[2] * q[1],
    p[2] * q[0] - p[0] * q[2],
    p[0] * q[1] - p[1] * q[0],
  ];
  const skalar = (p: V, q: V) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  let najblizsze: number | null = null;
  for (const [a, b, c] of tr) {
    const e1 = odejmij(b, a);
    const e2 = odejmij(c, a);
    const h = iloczyn(d, e2);
    const det = skalar(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = odejmij(o, a);
    const u = skalar(s, h) / det;
    if (u < 0 || u > 1) continue;
    const q = iloczyn(s, e1);
    const v = skalar(d, q) / det;
    if (v < 0 || u + v > 1) continue;
    const t = skalar(e2, q) / det;
    if (t > 1e-9 && (najblizsze === null || t < najblizsze)) najblizsze = t;
  }
  return najblizsze;
}

/** Czy promień trafia któryś z trójkątów. */
export const promienTrafia = (tr: readonly [V, V, V][], o: V, d: V) =>
  promienOdleglosc(tr, o, d) !== null;

/** Pole powierzchni trójkątów (m²). */
export function poleTrojkatow(tr: readonly [V, V, V][]): number {
  return tr.reduce((suma, [a, b, c]) => {
    const u: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w: V = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return (
      suma +
      Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) /
        2
    );
  }, 0);
}
