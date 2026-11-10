import type { Punkt } from '@/geometria/odcinki';
import { KOLORY_LINIOWE, type Rgb } from './materialy';
import { powierzchniaKoloru } from './grafika/powierzchnie';

/** Indeks rodzaju powierzchni po składowych koloru (0 — neutralna, gdy kolor spoza `KOLORY`). */
const POWIERZCHNIA_PO_KOLORZE = new Map<string, number>(
  (Object.keys(KOLORY_LINIOWE) as (keyof typeof KOLORY_LINIOWE)[]).map((n) => [
    KOLORY_LINIOWE[n].join(','),
    powierzchniaKoloru(n),
  ]),
);

/**
 * Budowanie siatki trójkątów modelu (ADR-022). Geometrię liczymy w mm w układzie lokalnym
 * obiektu (x, y w rzucie, h w górę — układ prawoskrętny); dopiero `Przeksztalcenie` (z
 * `uklad.ts`) zamienia punkt na metry w układzie sceny. Przekształcenie jest obrotem, więc
 * obieg trójkątów (przeciwny do ruchu wskazówek zegara patrząc z zewnątrz) zostaje taki sam.
 * Bez indeksów: cieniowanie płaskie (`computeVertexNormals` na siatce bez indeksów).
 */

/** Punkt (x, y, h) w mm w układzie lokalnym obiektu. */
export type V3 = readonly [number, number, number];

/** Nazwane zakresy trójkątów siatki — do testów i późniejszego zaznaczania. */
export type NazwaCzesci =
  | 'fundamenty'
  | 'sciany'
  | 'szyby'
  | 'dach'
  | 'okna-dachowe'
  | 'slupy'
  | 'przesla'
  | 'bramy'
  | 'nawierzchnia'
  | 'pokrywa'
  | 'wlazy'
  | 'krag'
  | 'pien'
  | 'korona'
  | 'samochod'
  | 'stropy'
  | 'schody'
  | 'skrzydla'
  | 'szczegoly'
  | 'posadzki'
  | 'sufity'
  | 'okladziny'
  | 'meble';

export interface CzescSiatki {
  nazwa: NazwaCzesci;
  /** Indeks pierwszego trójkąta części. */
  od: number;
  liczba: number;
}

export interface SiatkaObiektu {
  /** Trzy wierzchołki na trójkąt, po trzy liczby (x, y, z) w metrach w układzie sceny. */
  pozycje: Float32Array;
  /** Liniowe RGB, tyle samo wierzchołków co w `pozycje`. */
  kolory: Float32Array;
  /** Indeks rodzaju powierzchni (`grafika/powierzchnie`) dla każdego wierzchołka. */
  powierzchnie: Float32Array;
  czesci: CzescSiatki[];
  /**
   * Liczby elementów szczegółów architektury budynku (E9-10: parapety, rynny, kominy…) — tylko dla
   * siatki zbudowanej ze szczegółami; hak testowy je odczytuje. Szczegóły to część `szczegoly`.
   */
  szczegoly?: Readonly<Record<string, number>>;
}

export type Przeksztalcenie = (p: V3) => readonly [number, number, number];

/** Granica pola (podwojonego, mm²), poniżej której trójkąt uznajemy za zerowy i pomijamy. */
const PROG_POLA = 1e-6;

const roznica = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const wektorowy = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const skalarny = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export class BudowniczySiatki {
  private readonly pozycje = new Map<NazwaCzesci, number[]>();
  private readonly kolory = new Map<NazwaCzesci, number[]>();
  private readonly powierzchnie = new Map<NazwaCzesci, number[]>();

  constructor(private readonly przeksztalc: Przeksztalcenie) {}

  /**
   * Trójkąt częścią `czesc`. `normalna` to oczekiwany kierunek przodu (na zewnątrz bryły) —
   * obieg wierzchołków dobieramy sami, więc wywołujący nie pilnuje kolejności. Trójkąty
   * zerowe pomijamy. `rodzaj` — indeks rodzaju powierzchni zamiast wynikającego z koloru
   * (np. szyba świecąca nocą ma ten sam kolor co zwykła).
   */
  trojkat(
    czesc: NazwaCzesci,
    a: V3,
    b: V3,
    c: V3,
    kolor: Rgb,
    normalna: V3,
    rodzaj?: number,
  ): void {
    const n = wektorowy(roznica(b, a), roznica(c, a));
    if (Math.hypot(...n) < PROG_POLA) return;
    const odwroc = skalarny(n, normalna) < 0;
    const wierzcholki = odwroc ? [a, c, b] : [a, b, c];
    let poz = this.pozycje.get(czesc);
    let kol = this.kolory.get(czesc);
    let pow = this.powierzchnie.get(czesc);
    if (!poz || !kol || !pow) {
      poz = [];
      kol = [];
      pow = [];
      this.pozycje.set(czesc, poz);
      this.kolory.set(czesc, kol);
      this.powierzchnie.set(czesc, pow);
    }
    const indeks = rodzaj ?? POWIERZCHNIA_PO_KOLORZE.get(kolor.join(',')) ?? 0;
    for (const w of wierzcholki) {
      poz.push(...this.przeksztalc(w));
      kol.push(kolor[0], kolor[1], kolor[2]);
      pow.push(indeks);
    }
  }

  /** Czworokąt płaski (a, b, c, d po kolei po obwodzie) jako dwa trójkąty. */
  czworokat(
    czesc: NazwaCzesci,
    a: V3,
    b: V3,
    c: V3,
    d: V3,
    kolor: Rgb,
    normalna: V3,
    rodzaj?: number,
  ): void {
    this.trojkat(czesc, a, b, c, kolor, normalna, rodzaj);
    this.trojkat(czesc, a, c, d, kolor, normalna, rodzaj);
  }

  liczbaTrojkatow(): number {
    let suma = 0;
    for (const p of this.pozycje.values()) suma += p.length / 9;
    return suma;
  }

  zbuduj(): SiatkaObiektu {
    const czesci: CzescSiatki[] = [];
    const wszystkie = this.liczbaTrojkatow() * 9;
    const pozycje = new Float32Array(wszystkie);
    const kolory = new Float32Array(wszystkie);
    const powierzchnie = new Float32Array(wszystkie / 3);
    let od = 0;
    for (const [nazwa, p] of this.pozycje) {
      czesci.push({ nazwa, od: od / 9, liczba: p.length / 9 });
      pozycje.set(p, od);
      kolory.set(this.kolory.get(nazwa) ?? [], od);
      powierzchnie.set(this.powierzchnie.get(nazwa) ?? [], od / 3);
      od += p.length;
    }
    return { pozycje, kolory, powierzchnie, czesci };
  }
}

export interface ObwiedniaSiatki {
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * Prostopadłościan siatki (metry, układ sceny: x, y wzwyż, z) — całej albo jednej części.
 * Siatka bez trójkątów daje zera.
 */
export function obwiedniaSiatki(siatka: SiatkaObiektu, czesc?: NazwaCzesci): ObwiedniaSiatki {
  const zakresy = siatka.czesci.filter((c) => czesc === undefined || c.nazwa === czesc);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const z of zakresy) {
    for (let i = z.od * 9; i < (z.od + z.liczba) * 9; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = siatka.pozycje[i + k] as number;
        if (v < (min[k] as number)) min[k] = v;
        if (v > (max[k] as number)) max[k] = v;
      }
    }
  }
  if (!Number.isFinite(min[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

/**
 * Prostopadłościan bryły bez szczegółów architektury (część `szczegoly`: rynny, parapety, komin,
 * cokół wystają poza rzut i ponad pokrycie, więc nie należą do obwiedni obiektu — ADR-023: obwiednia
 * 3D = rzut 2D). Siatka bez szczegółów daje to samo co `obwiedniaSiatki(siatka)`.
 */
export function obwiedniaBryly(siatka: SiatkaObiektu): ObwiedniaSiatki {
  const reszta: SiatkaObiektu = {
    ...siatka,
    czesci: siatka.czesci.filter(
      (c) => c.nazwa !== 'szczegoly' && c.nazwa !== 'skrzydla' && c.nazwa !== 'fundamenty',
    ),
  };
  return obwiedniaSiatki(reszta);
}

export function liczbaTrojkatow(siatka: SiatkaObiektu): number {
  return siatka.pozycje.length / 9;
}

/** Punkt łańcucha: położenie w 3D i parametr, wzdłuż którego łańcuch rośnie. */
export interface Wierzcholek {
  p: V3;
  t: number;
}

/** Tolerancja parametrów łańcuchów (mm). */
export const EPS = 1e-6;

/**
 * „Zamek” — triangulacja pasa między dwoma łańcuchami wierzchołków o rosnącym parametrze:
 * każdy punkt obu łańcuchów zostaje wierzchołkiem (brak węzłów T), a równe parametry
 * (z tolerancją) zamykają czworokąt. Łańcuchy leżą na dwóch równoległych prostych, więc
 * trójkąty są niezdegenerowane i nie nakładają się.
 */
export function szyj(
  b: BudowniczySiatki,
  czesc: NazwaCzesci,
  a: readonly Wierzcholek[],
  c: readonly Wierzcholek[],
  kolor: Rgb,
  normalna: V3,
): void {
  let i = 0;
  let j = 0;
  while (i < a.length - 1 || j < c.length - 1) {
    const ta = i < a.length - 1 ? (a[i + 1] as Wierzcholek).t : Infinity;
    const tc = j < c.length - 1 ? (c[j + 1] as Wierzcholek).t : Infinity;
    const ai = (a[i] as Wierzcholek).p;
    const cj = (c[j] as Wierzcholek).p;
    if (Math.abs(ta - tc) <= EPS && ta !== Infinity) {
      const an = (a[i + 1] as Wierzcholek).p;
      const cn = (c[j + 1] as Wierzcholek).p;
      b.trojkat(czesc, ai, an, cn, kolor, normalna);
      b.trojkat(czesc, ai, cn, cj, kolor, normalna);
      i++;
      j++;
    } else if (ta < tc) {
      b.trojkat(czesc, ai, (a[i + 1] as Wierzcholek).p, cj, kolor, normalna);
      i++;
    } else {
      b.trojkat(czesc, ai, (c[j + 1] as Wierzcholek).p, cj, kolor, normalna);
      j++;
    }
  }
}

export interface OpcjePudelka {
  /** Numery boków (krawędź i → i + 1 rzutu), które rysujemy; domyślnie wszystkie. */
  boki?: readonly number[];
  /** Czy rysować górną ścianę (dolnej nie rysujemy nigdy — leży na terenie albo pod dachem). */
  gora?: boolean;
}

/**
 * Wielokąt wypukły leżący poziomo na wysokości `z` (wachlarz od pierwszego wierzchołka);
 * `gora` — przodem do góry (obieg `rogi` przeciwny do zegara patrząc z góry), inaczej do dołu.
 */
export function wieko(
  b: BudowniczySiatki,
  czesc: NazwaCzesci,
  kolor: Rgb,
  rogi: readonly Punkt[],
  z: number,
  gora: boolean,
): void {
  const p = (r: Punkt): V3 => [r[0], r[1], z];
  const pierwszy = rogi[0] as Punkt;
  for (let i = 1; i < rogi.length - 1; i++) {
    b.trojkat(czesc, p(pierwszy), p(rogi[i] as Punkt), p(rogi[i + 1] as Punkt), kolor, [
      0,
      0,
      gora ? 1 : -1,
    ]);
  }
}

/**
 * Graniastosłup pionowy nad wielokątem wypukłym `rogi` (kolejno przeciwnie do ruchu
 * wskazówek zegara) od `z0` do `z1`; ściany boczne zwrócone na zewnątrz, góra opcjonalnie,
 * dołu nie rysujemy nigdy.
 */
export function graniastoslup(
  b: BudowniczySiatki,
  czesc: NazwaCzesci,
  kolor: Rgb,
  rogi: readonly Punkt[],
  z0: number,
  z1: number,
  opcje: OpcjePudelka = {},
): void {
  const n = rogi.length;
  const nizej = (r: Punkt): V3 => [r[0], r[1], z0];
  const wyzej = (r: Punkt): V3 => [r[0], r[1], z1];
  for (let i = 0; i < n; i++) {
    if (opcje.boki && !opcje.boki.includes(i)) continue;
    const p = rogi[i] as Punkt;
    const q = rogi[(i + 1) % n] as Punkt;
    b.czworokat(czesc, nizej(p), nizej(q), wyzej(q), wyzej(p), kolor, [
      q[1] - p[1],
      p[0] - q[0],
      0,
    ]);
  }
  if (opcje.gora) wieko(b, czesc, kolor, rogi, z1, true);
}

/** Pudełko — graniastosłup nad czworokątem (prostokątem). */
export const pudelko = graniastoslup;

/**
 * Wierzchołki wielokąta foremnego o `n` bokach wpisanego w okrąg (przeciwnie do zegara).
 * `faza` (radiany) to kąt pierwszego wierzchołka w układzie, w którym leży `srodek`.
 */
export function okrag(srodek: Punkt, promien: number, n: number, faza: number): Punkt[] {
  return Array.from({ length: n }, (_, i): Punkt => {
    const t = faza + (2 * Math.PI * i) / n;
    return [srodek[0] + promien * Math.cos(t), srodek[1] + promien * Math.sin(t)];
  });
}
