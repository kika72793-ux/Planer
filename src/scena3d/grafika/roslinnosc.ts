import { KOLORY_LINIOWE, type Rgb } from '@/scena3d/materialy';
import { siatkaJednostkowa, type RodzajInstancji } from '@/scena3d/instancje';
import { indeksRodzaju } from './powierzchnie';

/**
 * Bogate bryły drzew i krzewów (E9-04). Czysty: bez Reacta, Three.js i WebGL.
 *
 * Instancja korony to nadal tylko przesunięcie i skala osi (`instancje.ts`), a siatka bazowa
 * (elipsoida 12 × 6 albo stożek 12-kątny) zostaje **uproszczoną bryłą dalekiego LOD** i jedynym
 * źródłem obwiedni obiektu (ADR-023: obwiednia 3D = rzut 2D). Bogata siatka dokłada do niej
 * „płaty” — kule (liściaste, krzewy) albo piętra stożków (iglaste) — w układzie jednostkowym
 * siatki bazowej, wszystkie w obrębie jej obwiedni. Cieniowanie wierzchołków (materiał TSL,
 * `materialRoslin.ts`) robi z tego dwa poziomy szczegółu **w jednym wywołaniu rysowania**:
 *
 * - LOD daleko (`lod = 0`): płaty zwinięte do punktu (trójkąty zerowe), rdzeń = siatka bazowa 1:1;
 * - LOD blisko (`lod = 1`): rdzeń zmniejszony (`rdzenXz`, `rdzenY`), płaty rozsunięte, a każdy płat
 *   dostaje własne przesunięcie i skalę wyliczone z id obiektu — drzewa różnią się kształtem.
 */

export type RodzajKorony = Extract<
  RodzajInstancji,
  'korona-lisciasta' | 'korona-iglasta' | 'krzew'
>;

export const RODZAJE_KORON: readonly RodzajKorony[] = [
  'korona-lisciasta',
  'korona-iglasta',
  'krzew',
];

export const czyKorona = (rodzaj: RodzajInstancji): rodzaj is RodzajKorony => rodzaj !== 'pien';

// --- Losowość z id -------------------------------------------------------------------------------

/** Skrót FNV-1a (32 bity) tekstu: ten sam id zawsze daje ten sam wynik, bez `Math.random`. */
export function skrotTekstu(tekst: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < tekst.length; i++) {
    h ^= tekst.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Generator mulberry32: liczby z [0, 1) z ziarna całkowitego. */
export function generator(ziarno: number): () => number {
  let a = ziarno | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Losowe cechy jednej instancji (z id obiektu): ziarna płatów, faza wiatru, odcień. */
export interface Losowe {
  /** Dwa ziarna z [0, 1) — z nich shader liczy skalę i przesunięcie każdego płata. */
  a: number;
  b: number;
  /** Faza ruchu na wietrze (radiany, 0…2π). */
  faza: number;
  /** Odcień koloru, 0…1 (0 — chłodniejszy i ciemniejszy, 1 — cieplejszy i jaśniejszy). */
  odcien: number;
}

export function losoweZId(id: string): Losowe {
  const los = generator(skrotTekstu(id));
  return { a: los(), b: los(), faza: los() * 2 * Math.PI, odcien: los() };
}

// --- LOD -----------------------------------------------------------------------------------------

/** Histereza LOD: z bryły pełnej schodzimy do uproszczonej dopiero poniżej tego ułamka progu. */
export const HISTEREZA_LOD = 0.85;

/**
 * Czy korona o średnicy `srednicaM` w odległości `odlegloscM` od kamery ma pełną bryłę. Miara to
 * stosunek średnicy do odległości (zbliżony do wielkości na ekranie), więc duże drzewa mają pełną
 * bryłę dalej niż krzewy. `prog` ≤ 0 — zawsze uproszczona; `bylBlisko` włącza histerezę.
 */
export function czyBlisko(
  srednicaM: number,
  odlegloscM: number,
  prog: number,
  bylBlisko: boolean,
): boolean {
  if (prog <= 0) return false;
  const stosunek = srednicaM / Math.max(odlegloscM, 1e-6);
  return stosunek >= (bylBlisko ? prog * HISTEREZA_LOD : prog);
}

// --- Parametry wspólne z shaderem ----------------------------------------------------------------

export interface ParametryKorony {
  /** Zakres skali płata (mnożnik promienia wokół jego środka) dla ziarna 0…1. */
  sk: readonly [number, number];
  /** Zakres przesunięcia środka płata (mnożnik wektora od środka bryły) dla ziarna 0…1. */
  pm: readonly [number, number];
  /** Skala rdzenia w poziomie i w pionie w trybie „blisko”. */
  rdzenXz: number;
  rdzenY: number;
  /** Wysokość względem podstawy korony (0…1) = `y · wA + wB` (y — współrzędna jednostkowa). */
  wA: number;
  wB: number;
}

export const PARAMETRY_KORONY: Readonly<Record<RodzajKorony, ParametryKorony>> = {
  'korona-lisciasta': {
    sk: [0.88, 1.08],
    pm: [0.94, 1.06],
    rdzenXz: 0.74,
    rdzenY: 0.74,
    wA: 0.5,
    wB: 0.5,
  },
  krzew: { sk: [0.88, 1.08], pm: [0.94, 1.06], rdzenXz: 0.78, rdzenY: 0.78, wA: 0.5, wB: 0.5 },
  'korona-iglasta': { sk: [0.86, 1], pm: [0.92, 1], rdzenXz: 0.5, rdzenY: 1, wA: 1, wB: 0 },
};

/** Amplituda wiatru: ułamek półwysokości korony (skali Y instancji) na samej górze korony. */
export const AMPLITUDA_WIATRU = 0.035;

/** Rozrzut szumu wierzchołków płatów (mnożnik promienia), obejmuje go obwiednia testów. */
export const SZUM_PLATA: readonly [number, number] = [0.94, 1.06];

// --- Siatka bogata -------------------------------------------------------------------------------

type V = readonly [number, number, number];

export interface SiatkaBogata {
  /** Trzy wierzchołki na trójkąt, jak w `SiatkaObiektu`: układ jednostkowy sceny (x, y wzwyż, z). */
  pozycje: Float32Array;
  kolory: Float32Array;
  powierzchnie: Float32Array;
  /** Numer płata wierzchołka: 0 — rdzeń (siatka bazowa), 1… — płaty. */
  platy: Float32Array;
  /** Środek płata na wierzchołek (3 liczby); rdzeń — zera. */
  srodki: Float32Array;
  /** Liczba płatów (bez rdzenia). */
  liczbaPlatow: number;
  /** Liczba trójkątów rdzenia (siatki bazowej); rdzeń to ostatnie trójkąty siatki, płaty są przed nim. */
  trojkatyRdzenia: number;
}

class Akumulator {
  readonly poz: number[] = [];
  readonly kol: number[] = [];
  readonly pow: number[] = [];
  readonly platy: number[] = [];
  readonly srodki: number[] = [];

  constructor(private readonly rodzajPowierzchni: number) {}

  /** Trójkąt płata `numer` o środku `srodek`; `wskazowka` — kierunek „na zewnątrz” (obieg dobieramy sami). */
  trojkat(numer: number, srodek: V, a: V, b: V, c: V, kolor: Rgb, wskazowka: V): void {
    const u: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w: V = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: V = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (Math.hypot(...n) < 1e-9) return;
    const odwroc = n[0] * wskazowka[0] + n[1] * wskazowka[1] + n[2] * wskazowka[2] < 0;
    for (const v of odwroc ? [a, c, b] : [a, b, c]) {
      this.poz.push(v[0], v[1], v[2]);
      this.kol.push(kolor[0], kolor[1], kolor[2]);
      this.pow.push(this.rodzajPowierzchni);
      this.platy.push(numer);
      this.srodki.push(srodek[0], srodek[1], srodek[2]);
    }
  }
}

const ogranicz = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const mnoz = (k: Rgb, f: number): Rgb => [k[0] * f, k[1] * f, k[2] * f];

/** Kula płata (8 boków × 3 pasy, 32 trójkąty) z szumem promienia; jaśniejsza u góry korony. */
function kula(
  acc: Akumulator,
  numer: number,
  srodek: V,
  promien: number,
  kolor: Rgb,
  los: () => number,
): void {
  const boki = 8;
  const pasy = 3;
  const pierscienie: V[][] = [];
  for (let j = 0; j <= pasy; j++) {
    const fi = -Math.PI / 2 + (Math.PI * j) / pasy;
    const biegun = j === 0 || j === pasy;
    pierscienie.push(
      Array.from({ length: boki }, (_, i): V => {
        const t = (2 * Math.PI * i) / boki + (j % 2) * (Math.PI / boki);
        const s = biegun ? 1 : SZUM_PLATA[0] + (SZUM_PLATA[1] - SZUM_PLATA[0]) * los();
        const r = biegun ? 0 : Math.cos(fi);
        return [
          srodek[0] + promien * s * r * Math.cos(t),
          srodek[1] + promien * s * Math.sin(fi),
          srodek[2] + promien * s * r * Math.sin(t),
        ];
      }),
    );
  }
  const ton = 0.95 + 0.1 * los();
  const dodaj = (a: V, b: V, c: V) => {
    const sr: V = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    // Jasność rośnie z wysokością w koronie (−1…1): dół w cieniu, góra w świetle.
    const wys = ogranicz((sr[1] + 1) / 2, 0, 1);
    acc.trojkat(numer, srodek, a, b, c, mnoz(kolor, (0.74 + 0.36 * wys) * ton), [
      sr[0] - srodek[0],
      sr[1] - srodek[1],
      sr[2] - srodek[2],
    ]);
  };
  for (let j = 0; j < pasy; j++) {
    const dol = pierscienie[j] as V[];
    const gora = pierscienie[j + 1] as V[];
    for (let i = 0; i < boki; i++) {
      const k = (i + 1) % boki;
      const [a, b, c, d] = [dol[i], dol[k], gora[k], gora[i]] as [V, V, V, V];
      dodaj(a, b, c);
      dodaj(a, c, d);
    }
  }
}

/** Piętro iglaste: stożek 12-kątny od `y0` (z denkiem) do wierzchołka na `y1`, poszarpany brzeg. */
function pietro(
  acc: Akumulator,
  numer: number,
  y0: number,
  y1: number,
  promien: number,
  kolor: Rgb,
  jasnosc: number,
  los: () => number,
): void {
  const boki = 12;
  const srodek: V = [0, y0, 0];
  const szczyt: V = [0, y1, 0];
  const brzeg = Array.from({ length: boki }, (_, i): V => {
    const t = (2 * Math.PI * i) / boki;
    const r = promien * (i % 2 === 0 ? 1 : 0.86 + 0.1 * los());
    return [r * Math.cos(t), y0, r * Math.sin(t)];
  });
  const ton = 0.96 + 0.08 * los();
  const k = mnoz(kolor, jasnosc * ton);
  for (let i = 0; i < boki; i++) {
    const p = brzeg[i] as V;
    const q = brzeg[(i + 1) % boki] as V;
    acc.trojkat(numer, srodek, p, q, szczyt, k, [p[0] + q[0], 0.3 * promien, p[2] + q[2]]);
    acc.trojkat(numer, srodek, srodek, p, q, mnoz(k, 0.7), [0, -1, 0]);
  }
}

interface PlatKuli {
  srodek: V;
  promien: number;
}

const PI2 = 2 * Math.PI;

const pierscienPlatow = (
  n: number,
  odleglosc: number,
  wysokosci: readonly number[],
  promien: number,
  faza: number,
): PlatKuli[] =>
  wysokosci.slice(0, n).map((y, k) => {
    const a = (PI2 * (k + faza)) / n;
    return { srodek: [odleglosc * Math.cos(a), y, odleglosc * Math.sin(a)], promien };
  });

/** Płaty koron liściastych: pięć kul wokół i dwie u góry (układ jednostkowy, y od −1 do 1). */
export const PLATY_LISCIASTE: readonly PlatKuli[] = [
  ...pierscienPlatow(5, 0.5, [-0.18, 0.05, -0.1, 0.12, -0.02], 0.38, 0.3),
  { srodek: [0.1, 0.5, 0.05], promien: 0.38 },
  { srodek: [-0.18, 0.38, -0.12], promien: 0.3 },
];

/** Płaty krzewu: cztery kule wokół i jedna u góry. */
export const PLATY_KRZEWU: readonly PlatKuli[] = [
  ...pierscienPlatow(4, 0.48, [0, -0.1, 0.08, -0.05], 0.38, 0.15),
  { srodek: [0, 0.45, 0.02], promien: 0.4 },
];

/** Piętra korony iglastej (y od 0 do 1): podstawa, wierzchołek, promień podstawy. */
export const PIETRA_IGLASTE: readonly (readonly [number, number, number])[] = [
  [0, 0.5, 0.97],
  [0.2, 0.7, 0.8],
  [0.38, 0.86, 0.62],
  [0.56, 1, 0.42],
];

/** Dodaje płaty korony do `acc` i zwraca ich liczbę; ziarno szumu zależy tylko od rodzaju. */
function zbudujPlaty(rodzaj: RodzajKorony, acc: Akumulator): number {
  const los = generator(skrotTekstu(`platy:${rodzaj}`));
  if (rodzaj === 'korona-iglasta') {
    PIETRA_IGLASTE.forEach(([y0, y1, r], k) => {
      pietro(acc, k + 1, y0, y1, r, KOLORY_LINIOWE.iglaste, 0.78 + 0.1 * k, los);
    });
    return PIETRA_IGLASTE.length;
  }
  const platy = rodzaj === 'krzew' ? PLATY_KRZEWU : PLATY_LISCIASTE;
  const kolor = rodzaj === 'krzew' ? KOLORY_LINIOWE.krzew : KOLORY_LINIOWE.lisciaste;
  platy.forEach((p, k) => kula(acc, k + 1, p.srodek, p.promien, kolor, los));
  return platy.length;
}

const pamiec = new Map<RodzajKorony, SiatkaBogata>();

/** Bogata siatka korony (liczona raz): siatka bazowa jako rdzeń + płaty. */
export function siatkaBogata(rodzaj: RodzajKorony): SiatkaBogata {
  let wynik = pamiec.get(rodzaj);
  if (wynik) return wynik;
  const baza = siatkaJednostkowa(rodzaj);
  const acc = new Akumulator(indeksRodzaju('trawa'));
  const liczbaPlatow = zbudujPlaty(rodzaj, acc);
  const wierzcholkiBazy = baza.pozycje.length / 3;
  // Płaty najpierw, rdzeń na końcu: w trybie „blisko” rdzeń jest w większości zasłonięty przez
  // płaty, więc test głębi odrzuca jego fragmenty przed cieniowaniem (mniej pracy na piksel).
  const polaczone = (a: number[], b: Float32Array) => {
    const w = new Float32Array(a.length + b.length);
    w.set(a);
    w.set(b, a.length);
    return w;
  };
  wynik = {
    pozycje: polaczone(acc.poz, baza.pozycje),
    kolory: polaczone(acc.kol, baza.kolory),
    powierzchnie: polaczone(acc.pow, baza.powierzchnie),
    platy: polaczone(acc.platy, new Float32Array(wierzcholkiBazy)),
    srodki: polaczone(acc.srodki, new Float32Array(wierzcholkiBazy * 3)),
    liczbaPlatow,
    trojkatyRdzenia: wierzcholkiBazy / 3,
  };
  pamiec.set(rodzaj, wynik);
  return wynik;
}
