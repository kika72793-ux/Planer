/**
 * Kolory modeli proceduralnych (ADR-022). Bez tekstur: kolor niesie każdy wierzchołek
 * (`vertexColors`), więc wszystkie modele dzielą jeden materiał. Kolory podajemy w sRGB (tak
 * je wybieramy), a do siatki trafiają liniowe — tak Three.js liczy oświetlenie.
 */

export type Rgb = readonly [number, number, number];

/** Składowa sRGB (0–1) → liniowa. */
function naLiniowy(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Kolor „#rrggbb” (sRGB) → składowe liniowe 0–1. */
export function kolorLiniowy(hex: string): Rgb {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`Kolor musi mieć postać #rrggbb: ${hex}`);
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => naLiniowy(parseInt(x ?? '0', 16) / 255));
  return [r ?? 0, g ?? 0, b ?? 0];
}

/** Kolory elementów w sRGB. */
export const KOLORY = {
  sciana: '#e9e1d0',
  scianaWewnatrz: '#f4efe4',
  osciezne: '#d6cdb8',
  szyba: '#5f87a8',
  dachowka: '#a8563b',
  papa: '#4b5059',
  podbitka: '#cfc6b3',
  rama: '#3b4048',
  drewno: '#9a7048',
  przeslo: '#b89466',
  brama: '#6d4c2f',
} as const;

export type NazwaKoloru = keyof typeof KOLORY;

/** Te same kolory, liniowe — gotowe do wpisania w atrybut `color` siatki. */
export const KOLORY_LINIOWE: Readonly<Record<NazwaKoloru, Rgb>> = Object.fromEntries(
  Object.entries(KOLORY).map(([nazwa, hex]) => [nazwa, kolorLiniowy(hex)]),
) as Record<NazwaKoloru, Rgb>;
