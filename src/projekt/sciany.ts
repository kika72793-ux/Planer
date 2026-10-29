import type { Punkt } from '@/geometria/odcinki';
import { cosSin } from '@/geometria/wielokat';
import type { Mm } from '@/wspolne/jednostki';
import { obrysLokalny, type ZObrysem } from './obrys';
import type { Dom, Otwor } from './schemat';

/**
 * Ściany budynku wyliczane z obrysu (E2-01, ADR-012, ADR-020). Obrys to wielokąt w układzie
 * lokalnym budynku (`outline`, a bez niego prostokąt `size`), obieg przeciwny do ruchu
 * wskazówek zegara; ściana k to bok od wierzchołka k do k + 1 (mod n). Prostokąt:
 *
 *        2 (N): (w,d) → (0,d)
 *   3 (W): (0,d) → (0,0)    1 (E): (w,0) → (w,d)
 *        0 (S): (0,0) → (w,0)
 *
 * `at` otworu mierzymy od początku boku — od narożnika lewego, patrząc na ścianę z zewnątrz.
 * Zapisane w projekcie są tylko otwory; geometria ścian wynika z obrysu, więc nie może się
 * z nim rozjechać.
 */

/** Rzeczywista długość ściany `bok` (bok ukośny — liczba niecałkowita); 0, gdy nie ma boku. */
export function dlugoscSciany(b: ZObrysem, bok: number): number {
  const obrys = obrysLokalny(b);
  const p = obrys[bok];
  const q = obrys[(bok + 1) % obrys.length];
  if (!p || !q) return 0;
  return Math.hypot(q[0] - p[0], q[1] - p[1]);
}

/** Identyfikator ściany w projekcie, np. „dom-1/5” — numer boku obrysu. */
export const idSciany = (idBudynku: string, bok: number) => `${idBudynku}/${bok}`;

export interface OtworNaScianie {
  otwor: Otwor;
  /** Krawędzie otworu w układzie działki (mm): od = `at`, do = `at + width` wzdłuż ściany. */
  od: Punkt;
  do: Punkt;
}

export interface ScianaDomu {
  id: string;
  /** Numer boku obrysu (0…n−1). */
  bok: number;
  /** Początek (narożnik, od którego mierzymy `at`) i koniec w układzie działki (mm). */
  od: Punkt;
  do: Punkt;
  /** Rzeczywista długość (mm). */
  dlugosc: Mm;
  /** Jednostkowa normalna zewnętrzna w układzie działki. */
  normalna: Punkt;
  /** Otwory od początku ściany. */
  otwory: OtworNaScianie[];
  /** Czy ściana ma okna lub drzwi — od tego zależy odległość od granicy (3 m / 4 m). */
  zOtworami: boolean;
}

/**
 * Przejście z układu lokalnego budynku do układu działki: `obroc` dla kierunków, `naDzialke`
 * dla punktów. „+ 0” zamienia ujemne zero na 0; dla obrotów o wielokrotność 90° wynik
 * punktów całkowitych jest całkowity.
 */
export function ukladDomu(dom: Pick<Dom, 'pos' | 'rot'>): {
  obroc: (p: Punkt) => Punkt;
  naDzialke: (p: Punkt) => Punkt;
} {
  const [cos, sin] = cosSin(dom.rot);
  const obroc = ([x, y]: Punkt): Punkt => [x * cos - y * sin + 0, x * sin + y * cos + 0];
  const naDzialke = (p: Punkt): Punkt => {
    const [x, y] = obroc(p);
    return [dom.pos[0] + x + 0, dom.pos[1] + y + 0];
  };
  return { obroc, naDzialke };
}

/** Jednostkowa normalna zewnętrzna boku k obrysu (lokalnie; obieg przeciwny do zegara). */
export function normalnaBoku(obrys: readonly Punkt[], k: number): Punkt {
  const a = obrys[k];
  const b = obrys[(k + 1) % obrys.length];
  if (!a || !b) return [0, 0];
  const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (dl === 0) return [0, 0];
  return [(b[1] - a[1]) / dl + 0, -(b[0] - a[0]) / dl + 0];
}

/** Budynek ze ścianami: dom, garaż, budynek gospodarczy. */
export type ObiektZeScianami = Pick<Dom, 'id' | 'pos' | 'rot' | 'size' | 'walls' | 'outline'>;

/** Ściany budynku w kolejności boków obrysu — zawsze n ścian, także bez zapisanych otworów. */
export function scianyDomu(dom: ObiektZeScianami): ScianaDomu[] {
  const { obroc, naDzialke } = ukladDomu(dom);
  const obrys = obrysLokalny(dom);
  return obrys.map((a, bok) => {
    const b = obrys[(bok + 1) % obrys.length] as Punkt;
    const dlugosc = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const kierunek: Punkt = [(b[0] - a[0]) / dlugosc, (b[1] - a[1]) / dlugosc];
    const wzdluz = (t: number): Punkt =>
      naDzialke([a[0] + kierunek[0] * t, a[1] + kierunek[1] * t]);
    const otwory = [...(dom.walls.find((s) => s.side === bok)?.openings ?? [])]
      .sort((x, y) => x.at - y.at)
      .map((otwor) => ({ otwor, od: wzdluz(otwor.at), do: wzdluz(otwor.at + otwor.width) }));
    return {
      id: idSciany(dom.id, bok),
      bok,
      od: naDzialke(a),
      do: naDzialke(b),
      dlugosc,
      normalna: obroc(normalnaBoku(obrys, bok)),
      otwory,
      zOtworami: otwory.length > 0,
    };
  });
}
