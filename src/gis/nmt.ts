import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { obszarPobrania, type DzialkaGis, type Punkt2180Mm } from './uklad';

/**
 * Siatka wysokości terenu (E11-03a, ADR-045): węzły wyrównane do wielokrotności kroku w EPSG:2180,
 * wysokości w mm n.p.m. (PL-EVRF2007-NH) jako `Int32Array`, braki danych osobno. Wiersze liczone od
 * południa (jak odpowiedź `api/gis`), kolumny od zachodu. Wysokość w punkcie — dwuliniowo, zaokrąglenie
 * raz na końcu; brak któregokolwiek z potrzebnych węzłów → `null`.
 */

export type KrokSiatki = 1000 | 2000;

export interface ParametrySiatkiNmt {
  readonly e0Mm: number;
  readonly n0Mm: number;
  readonly krokMm: KrokSiatki;
  readonly kolumny: number;
  readonly wiersze: number;
}

export interface SiatkaWysokosci extends ParametrySiatkiNmt {
  /** Wysokości w mm, indeks `wiersz · kolumny + kolumna`; w brakach — 0. */
  readonly h: Int32Array;
  /** 1 = brak danych w węźle. */
  readonly brak: Uint8Array;
}

/** Blok danych z `api/gis` (`siatka` z odpowiedzi). */
export interface BlokWysokosci extends ParametrySiatkiNmt {
  readonly h: readonly (number | null)[];
}

/** Najwięcej węzłów siatki działki (krok 1 m, potem 2 m). */
export const MAKS_WEZLOW_SIATKI = 10_000;
/** Najwięcej węzłów jednego zapytania do proxy. */
export const MAKS_WEZLOW_ZAPYTANIA = 2_500;
/** Bok bloku zapytania w węzłach (50 × 50 = 2 500). */
export const BOK_BLOKU = 50;
export const MARGINES_TERENU_MM = 20_000;
export const BLAD_ZA_DUZA = 'Działka za duża dla terenu';

/** Zaokrąglenie połówek od zera, bez `-0`. */
export function zaokraglijMm(x: number): number {
  const w = Math.sign(x) * Math.round(Math.abs(x));
  return w === 0 ? 0 : w;
}

/**
 * Parametry siatki dla działki: obwiednia granicy + 20 m wyrównana do kroku; krok 1 m do
 * 10 000 węzłów, inaczej 2 m do 10 000, inaczej odmowa „Działka za duża dla terenu”.
 */
export function ustalSiatke(site: DzialkaGis): Wynik<ParametrySiatkiNmt> {
  for (const krokMm of [1000, 2000] as const) {
    const o = obszarPobrania(site, MARGINES_TERENU_MM, krokMm);
    if (!o.ok) return o;
    const kolumny = (o.wartosc.maxWschod - o.wartosc.minWschod) / krokMm + 1;
    const wiersze = (o.wartosc.maxPolnoc - o.wartosc.minPolnoc) / krokMm + 1;
    if (kolumny * wiersze <= MAKS_WEZLOW_SIATKI) {
      return sukces({
        e0Mm: o.wartosc.minWschod,
        n0Mm: o.wartosc.minPolnoc,
        krokMm,
        kolumny,
        wiersze,
      });
    }
  }
  return porazka(`${BLAD_ZA_DUZA} (najwyżej ${MAKS_WEZLOW_SIATKI} węzłów przy kroku 2 m).`);
}

/** Pusta siatka (wszystko brak danych). */
export function utworzSiatke(p: ParametrySiatkiNmt): SiatkaWysokosci {
  const n = p.kolumny * p.wiersze;
  return { ...p, h: new Int32Array(n), brak: new Uint8Array(n).fill(1) };
}

const wDol = (a: number, k: number): number => a - (((a % k) + k) % k);

/**
 * Zapytania do proxy: pełne bloki 50 × 50 węzłów wyrównane do siatki globalnej w EPSG:2180
 * (blok ma te same współrzędne i klucz pamięci dla sąsiednich działek), pokrywające siatkę.
 */
export function planZapytan(p: ParametrySiatkiNmt): ParametrySiatkiNmt[] {
  const bok = BOK_BLOKU * p.krokMm;
  const eOd = wDol(p.e0Mm, bok);
  const nOd = wDol(p.n0Mm, bok);
  const eDo = p.e0Mm + (p.kolumny - 1) * p.krokMm;
  const nDo = p.n0Mm + (p.wiersze - 1) * p.krokMm;
  const bloki: ParametrySiatkiNmt[] = [];
  for (let n = nOd; n <= nDo; n += bok) {
    for (let e = eOd; e <= eDo; e += bok) {
      bloki.push({ e0Mm: e, n0Mm: n, krokMm: p.krokMm, kolumny: BOK_BLOKU, wiersze: BOK_BLOKU });
    }
  }
  return bloki;
}

/**
 * Wstawia blok z odpowiedzi do siatki (węzły poza siatką pomijane). Zwraca liczbę węzłów z danymi.
 * Błąd: inny krok, węzły niewyrównane do siatki albo liczba wartości niezgodna z wymiarami.
 */
export function wstawBlok(s: SiatkaWysokosci, b: BlokWysokosci): Wynik<number> {
  if (
    b.krokMm !== s.krokMm ||
    (b.e0Mm - s.e0Mm) % s.krokMm !== 0 ||
    (b.n0Mm - s.n0Mm) % s.krokMm !== 0 ||
    b.h.length !== b.kolumny * b.wiersze
  ) {
    return porazka('Blok wysokości niezgodny z siatką.');
  }
  const di = (b.e0Mm - s.e0Mm) / s.krokMm;
  const dj = (b.n0Mm - s.n0Mm) / s.krokMm;
  let ile = 0;
  for (let j = 0; j < b.wiersze; j++) {
    for (let i = 0; i < b.kolumny; i++) {
      const gi = di + i;
      const gj = dj + j;
      if (gi < 0 || gj < 0 || gi >= s.kolumny || gj >= s.wiersze) continue;
      const wartosc = b.h[j * b.kolumny + i];
      const idx = gj * s.kolumny + gi;
      if (wartosc === null || wartosc === undefined || !Number.isSafeInteger(wartosc)) {
        s.brak[idx] = 1;
        s.h[idx] = 0;
      } else {
        s.brak[idx] = 0;
        s.h[idx] = wartosc;
        ile++;
      }
    }
  }
  return sukces(ile);
}

/** Najniższa i najwyższa wysokość węzłów z danymi (mm); `null`, gdy brak danych. */
export function zakresWysokosci(s: SiatkaWysokosci): { minMm: number; maxMm: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < s.h.length; i++) {
    if (s.brak[i] === 1) continue;
    const v = s.h[i] as number;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return min === Infinity ? null : { minMm: min, maxMm: max };
}

/**
 * Wysokość terenu w punkcie EPSG:2180 (mm): dwuliniowo z czterech węzłów komórki, zaokrąglona raz
 * na końcu. `null` poza siatką albo gdy brakuje węzła o niezerowej wadze (punkt w węźle potrzebuje
 * tylko tego węzła).
 */
export function wysokoscW(s: SiatkaWysokosci, p: Punkt2180Mm): number | null {
  const [e, n] = p;
  const k = s.krokMm;
  const eMax = s.e0Mm + (s.kolumny - 1) * k;
  const nMax = s.n0Mm + (s.wiersze - 1) * k;
  if (!(e >= s.e0Mm && e <= eMax && n >= s.n0Mm && n <= nMax)) return null;
  const i = Math.min(Math.floor((e - s.e0Mm) / k), Math.max(s.kolumny - 2, 0));
  const j = Math.min(Math.floor((n - s.n0Mm) / k), Math.max(s.wiersze - 2, 0));
  const tx = e - (s.e0Mm + i * k);
  const ty = n - (s.n0Mm + j * k);
  const w = (di: number, dj: number): number => (j + dj) * s.kolumny + i + di;
  const wx = [k - tx, tx] as const;
  const wy = [k - ty, ty] as const;
  for (const dj of [0, 1] as const) {
    for (const di of [0, 1] as const) {
      // węzeł o wadze zero nie jest potrzebny (punkt w węźle albo na krawędzi komórki)
      if ((wx[di] as number) > 0 && (wy[dj] as number) > 0 && s.brak[w(di, dj)] === 1) return null;
    }
  }
  const h = (di: number, dj: number): number =>
    (wx[di] as number) > 0 && (wy[dj] as number) > 0 ? (s.h[w(di, dj)] as number) : 0;
  const licznik =
    h(0, 0) * wx[0] * wy[0] +
    h(1, 0) * wx[1] * wy[0] +
    h(0, 1) * wx[0] * wy[1] +
    h(1, 1) * wx[1] * wy[1];
  return zaokraglijMm(licznik / (k * k));
}

/** Wysokość w punkcie lokalnym działki (mm) — przesunięcie o `origin2180`. */
export function wysokoscLokalna(
  s: SiatkaWysokosci,
  origin2180: Punkt2180Mm,
  p: readonly [number, number],
): number | null {
  return wysokoscW(s, [p[0] + origin2180[0], p[1] + origin2180[1]]);
}
