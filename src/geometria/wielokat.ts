import type { SetneStopnia } from '@/wspolne/jednostki';
import {
  czyOdcinkiSiePrzecinaja,
  czyPunktNaOdcinku,
  iloczynWektorowy,
  odlegloscOdcinkow,
  odlegloscPunktOdcinek,
  odlegloscPunktow,
  type Punkt,
} from './odcinki';

/** Wielokąt jako lista wierzchołków; ostatni łączy się z pierwszym (bez powtórzenia). */
export type Wielokat = readonly Punkt[];

export type Orientacja = 'przeciwnie' | 'zgodnie' | 'zdegenerowany';
export type PolozeniePunktu = 'wewnatrz' | 'na-krawedzi' | 'na-zewnatrz';

export interface Obwiednia {
  min: Punkt;
  max: Punkt;
}

/** Boki wielokąta: [wierzchołek i, wierzchołek i+1]. */
export function boki(w: Wielokat): [Punkt, Punkt][] {
  return w.map((p, i) => [p, w[(i + 1) % w.length] as Punkt]);
}

/** Pole ze znakiem (mm²): dodatnie dla obiegu przeciwnego do ruchu wskazówek zegara. */
export function poleZeZnakiem(w: Wielokat): number {
  let suma = 0;
  for (const [a, b] of boki(w)) suma += a[0] * b[1] - b[0] * a[1];
  return suma / 2;
}

export function pole(w: Wielokat): number {
  return Math.abs(poleZeZnakiem(w));
}

export function orientacja(w: Wielokat): Orientacja {
  const p = poleZeZnakiem(w);
  return p > 0 ? 'przeciwnie' : p < 0 ? 'zgodnie' : 'zdegenerowany';
}

export function dlugosciBokow(w: Wielokat): number[] {
  return boki(w).map(([a, b]) => odlegloscPunktow(a, b));
}

export function obwod(w: Wielokat): number {
  return dlugosciBokow(w).reduce((s, d) => s + d, 0);
}

export function obwiednia(w: Wielokat): Obwiednia {
  const xs = w.map((p) => p[0]);
  const ys = w.map((p) => p[1]);
  return { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] };
}

/**
 * Kąty wewnętrzne w wierzchołkach, w stopniach (0–360; > 180 w wierzchołkach wklęsłych).
 * Działa dla obu orientacji. Wierzchołek współliniowy ma 180°.
 */
export function katyWewnetrzne(w: Wielokat): number[] {
  const znak = orientacja(w) === 'zgodnie' ? -1 : 1;
  return w.map((b, i) => {
    const a = w[(i - 1 + w.length) % w.length] as Punkt;
    const c = w[(i + 1) % w.length] as Punkt;
    const bc: Punkt = [c[0] - b[0], c[1] - b[1]];
    const ba: Punkt = [a[0] - b[0], a[1] - b[1]];
    const wektorowy = znak * (bc[0] * ba[1] - bc[1] * ba[0]);
    const skalarny = bc[0] * ba[0] + bc[1] * ba[1];
    const kat = (Math.atan2(wektorowy, skalarny) * 180) / Math.PI;
    return kat < 0 ? kat + 360 : kat;
  });
}

/** Położenie punktu względem wielokąta; krawędź sprawdzana dokładnie (przed testem promienia). */
export function polozeniePunktu(p: Punkt, w: Wielokat): PolozeniePunktu {
  let wewnatrz = false;
  for (const [a, b] of boki(w)) {
    if (czyPunktNaOdcinku(p, a, b)) return 'na-krawedzi';
    // Reguła półotwarta: krawędź liczy się, gdy dokładnie jeden koniec jest powyżej p.
    if (a[1] > p[1] !== b[1] > p[1]) {
      const strona = iloczynWektorowy(a, b, p);
      if (b[1] > a[1] ? strona > 0 : strona < 0) wewnatrz = !wewnatrz;
    }
  }
  return wewnatrz ? 'wewnatrz' : 'na-zewnatrz';
}

/**
 * Czy wielokąt jest prosty: co najmniej 3 wierzchołki, niezerowe pole, boki niezerowej
 * długości i boki niesąsiednie bez punktów wspólnych.
 *
 * Boki sąsiednie, które zawracają po sobie, nie wymagają osobnego testu: dla n ≥ 4 koniec
 * krótszego leży na dłuższym i należy do boku z nim niesąsiedniego; dla n = 3 zawracanie
 * oznacza zerowe pole.
 */
export function czyProsty(w: Wielokat): boolean {
  const n = w.length;
  if (n < 3 || poleZeZnakiem(w) === 0) return false;
  const lista = boki(w);
  for (let i = 0; i < n; i++) {
    const [a, b] = lista[i] as [Punkt, Punkt];
    if (a[0] === b[0] && a[1] === b[1]) return false;
    // j ≤ n − 2 dla i = 0: bok n − 1 sąsiaduje z bokiem 0.
    for (let j = i + 2; j < (i === 0 ? n - 1 : n); j++) {
      const [c, d] = lista[j] as [Punkt, Punkt];
      if (czyOdcinkiSiePrzecinaja(a, b, c, d)) return false;
    }
  }
  return true;
}

/** Odległość punktu od brzegu wielokąta (niezależnie od tego, czy punkt jest w środku). */
export function odlegloscOdBrzegu(p: Punkt, w: Wielokat): number {
  return Math.min(...boki(w).map(([a, b]) => odlegloscPunktOdcinek(p, a, b)));
}

/** Najmniejsza odległość między brzegami wielokątów; 0, gdy się przecinają lub jeden zawiera drugi. */
export function odlegloscWielokatow(a: Wielokat, b: Wielokat): number {
  const p0 = a[0];
  const q0 = b[0];
  if (p0 && polozeniePunktu(p0, b) !== 'na-zewnatrz') return 0;
  if (q0 && polozeniePunktu(q0, a) !== 'na-zewnatrz') return 0;
  let min = Infinity;
  for (const [p, q] of boki(a)) {
    for (const [r, s] of boki(b)) {
      min = Math.min(min, odlegloscOdcinkow(p, q, r, s));
      if (min === 0) return 0;
    }
  }
  return min;
}

/** Dokładny cosinus i sinus dla wielokrotności 90°, żeby prostokąty ustawione prosto miały całkowite narożniki. */
export function cosSin(kat: SetneStopnia): [number, number] {
  const k = ((kat % 36_000) + 36_000) % 36_000;
  if (k === 0) return [1, 0];
  if (k === 9000) return [0, 1];
  if (k === 18_000) return [-1, 0];
  if (k === 27_000) return [0, -1];
  const rad = (k / 100) * (Math.PI / 180);
  return [Math.cos(rad), Math.sin(rad)];
}

/**
 * Narożniki prostokąta obiektu (ADR-004): narożnik lokalny (0, 0) w `pos`, obrót `rot`
 * wokół `pos` przeciwnie do ruchu wskazówek zegara. Kolejność: (0,0), (w,0), (w,h), (0,h)
 * — obieg przeciwny do ruchu wskazówek zegara.
 */
export function prostokat(pos: Punkt, rozmiar: Punkt, rot: SetneStopnia): Punkt[] {
  const [cos, sin] = cosSin(rot);
  const [w, h] = rozmiar;
  const lokalne: Punkt[] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  // „+ 0” zamienia ujemne zero (np. 0 · −1) na 0.
  return lokalne.map(([x, y]) => [pos[0] + x * cos - y * sin + 0, pos[1] + x * sin + y * cos + 0]);
}
