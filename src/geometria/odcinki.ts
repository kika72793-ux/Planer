/**
 * Punkty i odcinki na płaszczyźnie (ADR-009).
 *
 * Wejście: współrzędne w mm, zwykle całkowite, |x|, |y| ≤ MAKS_WSPOLRZEDNA. Dla takich danych
 * testy orientacji (iloczyn wektorowy) są dokładne — iloczyny nie przekraczają 2^53.
 * Odległości są liczbami rzeczywistymi; do wyświetlenia zaokrągla je interfejs.
 */

export type Punkt = readonly [number, number];

/** Iloczyn wektorowy (a − o) × (b − o): > 0 — b na lewo od o→a, < 0 — na prawo, 0 — współliniowe. */
export function iloczynWektorowy(o: Punkt, a: Punkt, b: Punkt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

export function odlegloscPunktow(a: Punkt, b: Punkt): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** Najbliższy punkt odcinka ab do punktu p. Odcinek zerowej długości traktujemy jak punkt. */
export function najblizszyPunktNaOdcinku(p: Punkt, a: Punkt, b: Punkt): Punkt {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dlugosc2 = dx * dx + dy * dy;
  if (dlugosc2 === 0) return a;
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / dlugosc2;
  if (t <= 0) return a;
  if (t >= 1) return b;
  return [a[0] + t * dx, a[1] + t * dy];
}

export function odlegloscPunktOdcinek(p: Punkt, a: Punkt, b: Punkt): number {
  return odlegloscPunktow(p, najblizszyPunktNaOdcinku(p, a, b));
}

/** Czy p leży na odcinku ab (włącznie z końcami). Dokładne dla współrzędnych całkowitych. */
export function czyPunktNaOdcinku(p: Punkt, a: Punkt, b: Punkt): boolean {
  return (
    iloczynWektorowy(a, b, p) === 0 &&
    Math.min(a[0], b[0]) <= p[0] &&
    p[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= p[1] &&
    p[1] <= Math.max(a[1], b[1])
  );
}

/** Czy odcinki ab i cd mają punkt wspólny (także styk końcami i nakładanie współliniowe). */
export function czyOdcinkiSiePrzecinaja(a: Punkt, b: Punkt, c: Punkt, d: Punkt): boolean {
  const o1 = Math.sign(iloczynWektorowy(a, b, c));
  const o2 = Math.sign(iloczynWektorowy(a, b, d));
  const o3 = Math.sign(iloczynWektorowy(c, d, a));
  const o4 = Math.sign(iloczynWektorowy(c, d, b));
  if (o1 !== o2 && o3 !== o4) return true;
  return (
    (o1 === 0 && czyPunktNaOdcinku(c, a, b)) ||
    (o2 === 0 && czyPunktNaOdcinku(d, a, b)) ||
    (o3 === 0 && czyPunktNaOdcinku(a, c, d)) ||
    (o4 === 0 && czyPunktNaOdcinku(b, c, d))
  );
}

/**
 * Punkt przecięcia prostych zawierających odcinki ab i cd, jeśli leży na obu odcinkach.
 * Dla odcinków równoległych (także współliniowych) zwraca null.
 */
export function punktPrzeciecia(a: Punkt, b: Punkt, c: Punkt, d: Punkt): Punkt | null {
  const r: Punkt = [b[0] - a[0], b[1] - a[1]];
  const s: Punkt = [d[0] - c[0], d[1] - c[1]];
  const mianownik = r[0] * s[1] - r[1] * s[0];
  if (mianownik === 0) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / mianownik;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / mianownik;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + t * r[0], a[1] + t * r[1]];
}

/** Najmniejsza odległość między odcinkami ab i cd (0, gdy się przecinają). */
export function odlegloscOdcinkow(a: Punkt, b: Punkt, c: Punkt, d: Punkt): number {
  if (czyOdcinkiSiePrzecinaja(a, b, c, d)) return 0;
  return Math.min(
    odlegloscPunktOdcinek(a, c, d),
    odlegloscPunktOdcinek(b, c, d),
    odlegloscPunktOdcinek(c, a, b),
    odlegloscPunktOdcinek(d, a, b),
  );
}

/**
 * Najbliższe sobie punkty odcinków ab i cd: [punkt na ab, punkt na cd]. Dla odcinków
 * przecinających się — dwa razy punkt przecięcia (dla współliniowych nachodzących — wspólny
 * koniec).
 */
export function najblizszePunktyOdcinkow(a: Punkt, b: Punkt, c: Punkt, d: Punkt): [Punkt, Punkt] {
  const x = punktPrzeciecia(a, b, c, d);
  if (x) return [x, x];
  const kandydaci: [Punkt, Punkt][] = [
    [a, najblizszyPunktNaOdcinku(a, c, d)],
    [b, najblizszyPunktNaOdcinku(b, c, d)],
    [najblizszyPunktNaOdcinku(c, a, b), c],
    [najblizszyPunktNaOdcinku(d, a, b), d],
  ];
  return kandydaci.reduce((m, k) => (odlegloscPunktow(...k) < odlegloscPunktow(...m) ? k : m));
}
