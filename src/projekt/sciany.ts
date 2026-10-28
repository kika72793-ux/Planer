import type { Punkt } from '@/geometria/odcinki';
import { cosSin } from '@/geometria/wielokat';
import type { Mm } from '@/wspolne/jednostki';
import type { Dom, Otwor, StronaSciany } from './schemat';

/**
 * Ściany domu wyliczane z obrysu (E2-01, ADR-012). Dom ma obrys prostokątny `size` w układzie
 * lokalnym (narożnik (0, 0) w `pos`, obrót `rot` przeciwnie do ruchu wskazówek zegara):
 *
 *        N: (0,d) → (w,d)
 *   W: (0,0) → (0,d)    E: (w,0) → (w,d)
 *        S: (0,0) → (w,0)
 *
 * Każda ściana zaczyna się w narożniku o mniejszej współrzędnej — od niego mierzymy `at`
 * otworu (schemat.ts). Zapisane w projekcie są tylko otwory; geometria ścian wynika z obrysu,
 * więc nie może się z nim rozjechać.
 */

/** Kolejność ścian: obieg przeciwny do ruchu wskazówek zegara, od ściany S. */
export const STRONY_SCIAN: readonly StronaSciany[] = ['S', 'E', 'N', 'W'];

/** Długość ściany: S i N — szerokość domu, E i W — głębokość. */
export function dlugoscSciany(size: readonly [Mm, Mm], strona: StronaSciany): Mm {
  return strona === 'S' || strona === 'N' ? size[0] : size[1];
}

/** Identyfikator ściany w projekcie, np. „dom-1/S” (stały, dopóki obrys jest prostokątem). */
export const idSciany = (idDomu: string, strona: StronaSciany) => `${idDomu}/${strona}`;

export interface OtworNaScianie {
  otwor: Otwor;
  /** Krawędzie otworu w układzie działki (mm): od = `at`, do = `at + width` wzdłuż ściany. */
  od: Punkt;
  do: Punkt;
}

export interface ScianaDomu {
  id: string;
  strona: StronaSciany;
  /** Początek (narożnik, od którego mierzymy `at`) i koniec w układzie działki (mm). */
  od: Punkt;
  do: Punkt;
  dlugosc: Mm;
  /** Jednostkowa normalna zewnętrzna w układzie działki. */
  normalna: Punkt;
  /** Otwory od początku ściany. */
  otwory: OtworNaScianie[];
  /** Czy ściana ma okna lub drzwi — od tego zależy odległość od granicy (3 m / 4 m). */
  zOtworami: boolean;
}

/** Ściana w układzie lokalnym domu: początek, koniec i normalna zewnętrzna. */
function lokalnie(strona: StronaSciany, [w, d]: readonly [Mm, Mm]): [Punkt, Punkt, Punkt] {
  switch (strona) {
    case 'S':
      return [
        [0, 0],
        [w, 0],
        [0, -1],
      ];
    case 'E':
      return [
        [w, 0],
        [w, d],
        [1, 0],
      ];
    case 'N':
      return [
        [0, d],
        [w, d],
        [0, 1],
      ];
    case 'W':
      return [
        [0, 0],
        [0, d],
        [-1, 0],
      ];
  }
}

/**
 * Przejście z układu lokalnego domu do układu działki: `obroc` dla kierunków, `naDzialke`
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

/** Jednostkowa normalna zewnętrzna ściany w układzie lokalnym domu. */
export const NORMALNA_LOKALNA: Readonly<Record<StronaSciany, Punkt>> = {
  S: [0, -1],
  E: [1, 0],
  N: [0, 1],
  W: [-1, 0],
};

/** Budynek ze ścianami: dom, garaż, budynek gospodarczy. */
export type ObiektZeScianami = Pick<Dom, 'id' | 'pos' | 'rot' | 'size' | 'walls'>;

/** Ściany domu w kolejności S, E, N, W — zawsze cztery, także bez zapisanych otworów. */

export function scianyDomu(dom: ObiektZeScianami): ScianaDomu[] {
  const { obroc, naDzialke } = ukladDomu(dom);
  return STRONY_SCIAN.map((strona) => {
    const [a, b, n] = lokalnie(strona, dom.size);
    const dlugosc = dlugoscSciany(dom.size, strona);
    const kierunek: Punkt = [(b[0] - a[0]) / dlugosc, (b[1] - a[1]) / dlugosc];
    const wzdluz = (t: number): Punkt =>
      naDzialke([a[0] + kierunek[0] * t, a[1] + kierunek[1] * t]);
    const otwory = [...(dom.walls.find((s) => s.side === strona)?.openings ?? [])]
      .sort((x, y) => x.at - y.at)
      .map((otwor) => ({ otwor, od: wzdluz(otwor.at), do: wzdluz(otwor.at + otwor.width) }));
    return {
      id: idSciany(dom.id, strona),
      strona,
      od: naDzialke(a),
      do: naDzialke(b),
      dlugosc,
      normalna: obroc(n),
      otwory,
      zOtworami: otwory.length > 0,
    };
  });
}
