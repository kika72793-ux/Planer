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
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Kolor musi mieć postać #rrggbb: ${hex}`);
  const wartosc = parseInt(hex.slice(1), 16);
  const kanal = (przesuniecie: number) => naLiniowy(((wartosc >> przesuniecie) & 255) / 255);
  return [kanal(16), kanal(8), kanal(0)];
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
  // Nawierzchnie, instalacje, zieleń i samochód (ADR-023).
  kostka: '#9ca3af',
  postoj: '#b8bcc4',
  deski: '#a47c52',
  beton: '#8d9299',
  wlaz: '#4f5660',
  kora: '#6b4a2f',
  lisciaste: '#5f8f2f',
  iglaste: '#2f6b45',
  krzew: '#6f9f3f',
  karoseria: '#b3262e',
  opona: '#23262b',
  // Obrzeże działki i krawędzie nawierzchni (E9-04).
  obrzeze: '#4b5563',
  krawezniki: '#b4b8bf',
  krawedz: '#7a7f87',
  // Szczegóły architektury (E9-10).
  szybaCiemna: '#2f4152',
  parapet: '#5a5f66',
  rynna: '#4a3d36',
  komin: '#9a5a45',
  cokol: '#6d6a64',
  lampa: '#eee8d8',
  // Kondygnacje (ADR-039).
  strop: '#d9d4c8',
  // Budowa w czasie (E16-03b): mur „surowy” (pustak, beton) przed tynkiem i elewacją.
  scianaSurowa: '#b4a58f',
  scianaWnetrzaSurowa: '#a9a49b',
  fundament: '#8a8e94',
} as const;

export type NazwaKoloru = keyof typeof KOLORY;

/** Te same kolory, liniowe — gotowe do wpisania w atrybut `color` siatki. */
export const KOLORY_LINIOWE: Readonly<Record<NazwaKoloru, Rgb>> = Object.fromEntries(
  Object.entries(KOLORY).map(([nazwa, hex]) => [nazwa, kolorLiniowy(hex)]),
) as Record<NazwaKoloru, Rgb>;
