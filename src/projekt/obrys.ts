import { iloczynWektorowy, type Punkt } from '@/geometria/odcinki';
import { czyProsty, obwiednia, poleZeZnakiem } from '@/geometria/wielokat';
import { MAKS_WSPOLRZEDNA, TOLERANCJA_OBLICZEN, type Mm } from '@/wspolne/jednostki';
import type { Dach, Sciana } from './schemat';

/**
 * Obrys budynku (E2-11, ADR-020): wielokąt w układzie lokalnym budynku (jak `pos`/`rot`,
 * ADR-004), obieg przeciwny do ruchu wskazówek zegara, najmniejsze x i y równe 0, `size` —
 * obwiednia. Brak `outline` = prostokąt `size`. Moduł importuje ze `schemat.ts` tylko typy
 * (schemat używa tych funkcji do walidacji).
 */

/** Najwięcej wierzchołków (boków) obrysu budynku. */
export const MAKS_BOKOW_OBRYSU = 64;

/** Budynek (albo inny obiekt) z rozmiarem i opcjonalnym obrysem. */
export interface ZObrysem {
  size: readonly [Mm, Mm];
  outline?: readonly Punkt[] | undefined;
}

/** Prostokąt kanoniczny `size`: (0,0), (w,0), (w,d), (0,d). */
export function prostokatKanoniczny([w, d]: readonly [Mm, Mm]): [Mm, Mm][] {
  return [
    [0, 0],
    [w, 0],
    [w, d],
    [0, d],
  ];
}

/** Obrys w układzie lokalnym: `outline` albo prostokąt `size`. */
export function obrysLokalny(b: ZObrysem): [Mm, Mm][] {
  return b.outline ? b.outline.map(([x, y]) => [x, y]) : prostokatKanoniczny(b.size);
}

const rowne = (a: readonly Punkt[], b: readonly Punkt[]) =>
  a.length === b.length && a.every((p, i) => p[0] === b[i]?.[0] && p[1] === b[i]?.[1]);

/** Czy obrys jest prostokątem kanonicznym `size` (brak `outline` albo te same 4 wierzchołki). */
export function czyObrysProstokatny(b: ZObrysem): boolean {
  return !b.outline || rowne(b.outline, prostokatKanoniczny(b.size));
}

/**
 * Błędy obrysu (ADR-020): liczba wierzchołków, liczby całkowite w zakresie, najmniejsze x i y
 * równe 0, `size` = obwiednia, brak zerowych boków i dwóch kolejnych boków na jednej prostej,
 * wielokąt prosty o obiegu przeciwnym do ruchu wskazówek zegara. Pusta lista — obrys poprawny.
 */
export function bledyObrysu(outline: readonly Punkt[], size: readonly [Mm, Mm]): string[] {
  const n = outline.length;
  if (n < 3 || n > MAKS_BOKOW_OBRYSU) {
    return [`Obrys budynku musi mieć od 3 do ${MAKS_BOKOW_OBRYSU} wierzchołków (ma ${n})`];
  }
  const calkowite = outline.every(
    (p) => p.length === 2 && p.every((x) => Number.isInteger(x) && x >= 0 && x <= MAKS_WSPOLRZEDNA),
  );
  if (!calkowite) {
    return [`Wierzchołki obrysu: liczby całkowite mm od 0 do ${MAKS_WSPOLRZEDNA}`];
  }
  const bledy: string[] = [];
  const { min, max } = obwiednia(outline);
  if (min[0] !== 0 || min[1] !== 0) {
    bledy.push('Obrys budynku: najmniejsze x i y wierzchołków muszą być równe 0');
  }
  if (max[0] !== size[0] || max[1] !== size[1]) {
    bledy.push(
      `Rozmiar budynku musi być obwiednią obrysu: ${max[0]} × ${max[1]} mm (jest ${size[0]} × ${size[1]} mm)`,
    );
  }
  const w = (i: number) => outline[((i % n) + n) % n] as Punkt;
  for (let i = 0; i < n; i++) {
    const a = w(i);
    const b = w(i + 1);
    if (a[0] === b[0] && a[1] === b[1]) {
      bledy.push(`Obrys budynku: wierzchołki ${i} i ${(i + 1) % n} są w tym samym miejscu`);
      // Zerowy bok i + 1 zgłasza kolejny krok pętli — nie liczymy go jako współliniowego.
    } else if (!rowne([b], [w(i + 2)]) && iloczynWektorowy(a, b, w(i + 2)) === 0) {
      bledy.push(`Obrys budynku: boki ${i} i ${(i + 1) % n} leżą na jednej prostej`);
    }
  }
  if (bledy.length > 0) return bledy;
  if (!czyProsty(outline)) {
    bledy.push('Obrys budynku przecina się sam ze sobą');
  } else if (poleZeZnakiem(outline) < 0) {
    bledy.push(
      'Obrys budynku: wierzchołki muszą być w kolejności przeciwnej do ruchu wskazówek zegara (są zgodnie z nim)',
    );
  }
  return bledy;
}

/** Czy bok k jest skrajny: cały obrys leży po wewnętrznej (lewej) stronie prostej boku. */
export function czyBokSkrajny(obrys: readonly Punkt[], k: number): boolean {
  const a = obrys[k];
  const b = obrys[(k + 1) % obrys.length];
  if (!a || !b) return false;
  return obrys.every((p) => iloczynWektorowy(a, b, p) >= 0);
}

/**
 * Szablon „L” (ADR-020): prostokąt w × d z wycięciem a × b w narożniku (w, d) — wierzchołki
 * (0,0), (w,0), (w,d−b), (w−a,d−b), (w−a,d), (0,d); 0 < a < w, 0 < b < d.
 */
export function obrysL(w: Mm, d: Mm, a: Mm, b: Mm): [Mm, Mm][] {
  return [
    [0, 0],
    [w, 0],
    [w, d - b],
    [w - a, d - b],
    [w - a, d],
    [0, d],
  ];
}

export interface WymiaryL {
  w: Mm;
  d: Mm;
  /** Szerokość i głębokość wycięcia. */
  a: Mm;
  b: Mm;
}

/** Wymiary „L”, jeśli obrys jest dokładnie szablonem `obrysL`; inaczej null. */
export function rozpoznajL(outline: readonly Punkt[] | undefined): WymiaryL | null {
  if (!outline || outline.length !== 6) return null;
  const w = outline[1]?.[0] ?? 0;
  const d = outline[5]?.[1] ?? 0;
  const a = w - (outline[3]?.[0] ?? 0);
  const b = d - (outline[2]?.[1] ?? 0);
  if (!(a > 0 && a < w && b > 0 && b < d)) return null;
  return rowne(outline, obrysL(w, d, a, b)) ? { w, d, a, b } : null;
}

/** Wynik zmiany obrysu: dane budynku po zmianie i otwory, których nie da się przenieść. */
export interface PrzeniesioneOtwory {
  /** Nowy obrys; brak — prostokąt `size`. */
  outline?: [Mm, Mm][];
  size: [Mm, Mm];
  walls: Sciana[];
  /** Nowy spadek dachu jednospadowego (tylko dla `shed`). */
  fall?: number;
  /** Identyfikatory otworów, które nie leżą na ścianach nowego obrysu. */
  nieprzeniesione: string[];
}

type Wektor = readonly [number, number];

function kierunekBoku(obrys: readonly Punkt[], k: number): { od: Punkt; u: Wektor; dl: number } {
  const a = obrys[k] as Punkt;
  const b = obrys[(k + 1) % obrys.length] as Punkt;
  const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { od: a, u: dl === 0 ? [0, 0] : [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl], dl };
}

/** Położenie punktu p na boku: odległość od początku wzdłuż boku albo null, gdy poza bokiem. */
function naBoku(p: Wektor, bok: { od: Punkt; u: Wektor; dl: number }): number | null {
  const vx = p[0] - bok.od[0];
  const vy = p[1] - bok.od[1];
  const t = vx * bok.u[0] + vy * bok.u[1];
  const poprzecznie = vx * bok.u[1] - vy * bok.u[0];
  if (Math.abs(poprzecznie) > TOLERANCJA_OBLICZEN) return null;
  if (t < -TOLERANCJA_OBLICZEN || t > bok.dl + TOLERANCJA_OBLICZEN) return null;
  return t;
}

const tenSamKierunek = (u: Wektor, v: Wektor) =>
  Math.abs(u[0] * v[1] - u[1] * v[0]) <= TOLERANCJA_OBLICZEN && u[0] * v[0] + u[1] * v[1] > 0;

/**
 * Przeniesienie otworów i spadku dachu na nowy obrys (operacja `setOutline`, ADR-020):
 * - ta sama liczba boków — ściana k zostaje ścianą k, `at` bez zmian (otwór, który się nie
 *   mieści, odrzuci walidacja wyniku);
 * - inna liczba boków — otwór zostaje w tym samym miejscu budynku, jeśli leży na boku nowego
 *   obrysu o tym samym kierunku (`at` z geometrii, zaokrąglone do mm); jednospadowy `fall`
 *   przechodzi na skrajny bok o tej samej normalnej (gdy takiego nie ma — na skrajny bok
 *   o normalnej najbliższej starej).
 * `nowy` = null albo prostokąt kanoniczny swojej obwiedni → wynik bez `outline`. Puste wpisy
 * `walls` znikają. Obrys `nowy` powinien być poprawny (`bledyObrysu`).
 */
export function przeniesOtwory(
  b: ZObrysem & { walls: readonly Sciana[]; roof?: Dach },
  nowy: readonly Punkt[] | null,
): PrzeniesioneOtwory {
  const stary = obrysLokalny(b);
  const docelowy: [Mm, Mm][] = (nowy ?? prostokatKanoniczny(b.size)).map(([x, y]) => [x, y]);
  const { max } = obwiednia(docelowy);
  const size: [Mm, Mm] = [max[0], max[1]];
  const prostokat = rowne(docelowy, prostokatKanoniczny(size));
  const wynik: PrzeniesioneOtwory = {
    ...(!prostokat && { outline: docelowy }),
    size,
    walls: [],
    nieprzeniesione: [],
  };

  if (stary.length === docelowy.length) {
    wynik.walls = b.walls
      .filter((s) => s.openings.length > 0)
      .map((s) => ({ side: s.side, openings: s.openings.map((o) => ({ ...o })) }));
    if (b.roof?.type === 'shed') wynik.fall = b.roof.fall;
    return wynik;
  }

  const bokiNowe = docelowy.map((_, j) => kierunekBoku(docelowy, j));
  const nowe = new Map<number, Sciana>();
  for (const sciana of b.walls) {
    if (sciana.side >= stary.length) {
      wynik.nieprzeniesione.push(...sciana.openings.map((o) => o.id));
      continue;
    }
    const s = kierunekBoku(stary, sciana.side);
    for (const otwor of sciana.openings) {
      const p0: Wektor = [s.od[0] + s.u[0] * otwor.at, s.od[1] + s.u[1] * otwor.at];
      const p1: Wektor = [
        s.od[0] + s.u[0] * (otwor.at + otwor.width),
        s.od[1] + s.u[1] * (otwor.at + otwor.width),
      ];
      const j = bokiNowe.findIndex(
        (bok) => tenSamKierunek(bok.u, s.u) && naBoku(p0, bok) !== null && naBoku(p1, bok) !== null,
      );
      const bok = bokiNowe[j];
      if (!bok) {
        wynik.nieprzeniesione.push(otwor.id);
        continue;
      }
      const at = Math.max(0, Math.round(naBoku(p0, bok) ?? 0)) + 0;
      const cel = nowe.get(j) ?? { side: j, openings: [] };
      cel.openings.push({ ...otwor, at });
      nowe.set(j, cel);
    }
  }
  wynik.walls = [...nowe.values()].sort((x, y) => x.side - y.side);

  if (b.roof?.type === 'shed' && b.roof.fall < stary.length) {
    const normalna = (u: Wektor): Wektor => [u[1], -u[0]];
    const stara = normalna(kierunekBoku(stary, b.roof.fall).u);
    let najlepszy = -1;
    let iloczyn = -Infinity;
    bokiNowe.forEach((bok, j) => {
      if (!czyBokSkrajny(docelowy, j)) return;
      const n = normalna(bok.u);
      const s = n[0] * stara[0] + n[1] * stara[1];
      if (s > iloczyn + TOLERANCJA_OBLICZEN) {
        iloczyn = s;
        najlepszy = j;
      }
    });
    wynik.fall = najlepszy >= 0 ? najlepszy : b.roof.fall;
  } else if (b.roof?.type === 'shed') {
    wynik.fall = b.roof.fall;
  }
  return wynik;
}
