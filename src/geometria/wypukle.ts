import type { Punkt } from './odcinki';
import { boki, orientacja, pole, polozeniePunktu, type Wielokat } from './wielokat';

/**
 * Wielokąty wypukłe (ADR-040, kolizje mebli): test rozdzielającej osi (SAT) z polem
 * nachodzenia i punkt wewnętrzny wielokąta prostego. Współrzędne w mm (mogą być ułamkowe —
 * rzuty obrócone); wyniki porównujemy z tolerancją `TOLERANCJA_STYKU`.
 */

/** Nachodzenie rzutów na osi (mm) uznawane za styk, nie kolizję — zaokrąglenia obrotu. */
export const TOLERANCJA_STYKU = 1e-6;

export interface KolizjaWypuklych {
  /** Wnętrza się przenikają (styk krawędzią albo wierzchołkiem — nie). */
  koliduje: boolean;
  /** Pole części wspólnej (mm²); 0 bez kolizji. */
  pole: number;
}

/** Rzut wielokąta na oś `n` (nieznormalizowaną): [min, max]. */
function rzut(w: Wielokat, n: Punkt): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const [x, y] of w) {
    const t = x * n[0] + y * n[1];
    if (t < min) min = t;
    if (t > max) max = t;
  }
  return [min, max];
}

/** Czy istnieje oś rozdzielająca (normalna boku `a` albo `b`), także przy samym styku. */
function rozdzielone(a: Wielokat, b: Wielokat): boolean {
  for (const w of [a, b]) {
    for (const [p, q] of boki(w)) {
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const dl = Math.hypot(dx, dy);
      if (dl === 0) continue;
      const n: Punkt = [-dy / dl, dx / dl];
      const [aMin, aMax] = rzut(a, n);
      const [bMin, bMax] = rzut(b, n);
      if (Math.min(aMax, bMax) - Math.max(aMin, bMin) <= TOLERANCJA_STYKU) return true;
    }
  }
  return false;
}

/** Wielokąt w obiegu przeciwnym do ruchu wskazówek zegara. */
const przeciwnie = (w: Wielokat): Wielokat => (orientacja(w) === 'zgodnie' ? [...w].reverse() : w);

/**
 * Część wspólna dwóch wielokątów wypukłych (Sutherland–Hodgman: `a` przycinany kolejnymi
 * bokami `b`). Pusta lista — brak części wspólnej o dodatnim polu.
 */
export function czescWspolnaWypuklych(a: Wielokat, b: Wielokat): Punkt[] {
  let wynik: Punkt[] = [...przeciwnie(a)];
  for (const [p, q] of boki(przeciwnie(b))) {
    if (wynik.length === 0) break;
    const strona = (r: Punkt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const wejscie = wynik;
    wynik = [];
    wejscie.forEach((s, i) => {
      const e = wejscie[(i + 1) % wejscie.length] as Punkt;
      const ss = strona(s);
      const se = strona(e);
      if (ss >= 0) wynik.push(s);
      if (ss >= 0 !== se >= 0) {
        const t = ss / (ss - se);
        wynik.push([s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])]);
      }
    });
  }
  return wynik.length >= 3 ? wynik : [];
}

/**
 * Kolizja dwóch wielokątów wypukłych (SAT): wnętrza się przenikają, gdy żadna normalna boku
 * nie rozdziela rzutów (styk krawędzią lub wierzchołkiem to brak kolizji). Przy kolizji
 * `pole` — pole części wspólnej. Funkcja symetryczna względem kolejności argumentów.
 */
export function kolizjaWypuklych(a: Wielokat, b: Wielokat): KolizjaWypuklych {
  if (a.length < 3 || b.length < 3 || rozdzielone(a, b)) return { koliduje: false, pole: 0 };
  return { koliduje: true, pole: pole(czescWspolnaWypuklych(a, b)) };
}

/**
 * Punkt na pewno we wnętrzu wielokąta prostego (także wklęsłego) — np. do przypięcia etykiety
 * albo nadpisania pomieszczenia: środek ciężkości wierzchołków, gdy leży we wnętrzu, a inaczej
 * środek najszerszego odcinka wnętrza na poziomej prostej między dwiema różnymi wartościami y
 * wierzchołków najbliżej środka. Null — wielokąt zdegenerowany (bez wnętrza).
 */
export function punktWewnetrzny(w: Wielokat): Punkt | null {
  if (w.length < 3 || pole(w) === 0) return null;
  const sx = w.reduce((s, p) => s + p[0], 0) / w.length;
  const sy = w.reduce((s, p) => s + p[1], 0) / w.length;
  if (polozeniePunktu([sx, sy], w) === 'wewnatrz') return [sx, sy];
  const ys = [...new Set(w.map((p) => p[1]))].sort((a, b) => a - b);
  // Proste w połowie między kolejnymi y wierzchołków — od najbliższej środka.
  const proste = ys
    .slice(1)
    .map((y, i) => ((ys[i] as number) + y) / 2)
    .sort((a, b) => Math.abs(a - sy) - Math.abs(b - sy));
  for (const y of proste) {
    const xs: number[] = [];
    for (const [p, q] of boki(w)) {
      if (p[1] > y !== q[1] > y) xs.push(p[0] + ((y - p[1]) * (q[0] - p[0])) / (q[1] - p[1]));
    }
    xs.sort((a, b) => a - b);
    let najlepszy: Punkt | null = null;
    let szerokosc = 0;
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const d = (xs[i + 1] as number) - (xs[i] as number);
      if (d > szerokosc) {
        szerokosc = d;
        najlepszy = [((xs[i] as number) + (xs[i + 1] as number)) / 2, y];
      }
    }
    if (najlepszy && polozeniePunktu(najlepszy, w) === 'wewnatrz') return najlepszy;
  }
  return null;
}
