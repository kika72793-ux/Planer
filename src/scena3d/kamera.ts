import type { ObwiedniaM } from './uklad';

/** Nachylenie kamery początkowej nad terenem. */
export const NACHYLENIE_START = 35;
/** Najmniejsza odległość kamery od celu, m. */
export const MIN_ODLEGLOSC = 5;
/** Kąt biegunowy graniczny OrbitControls (od pionu): kamera nie schodzi pod teren. */
export const MAKS_KAT_BIEGUNOWY = (85 * Math.PI) / 180;

export interface UstawienieKamery {
  pozycja: [number, number, number];
  cel: [number, number, number];
  minOdleglosc: number;
  maxOdleglosc: number;
}

/** Przekątna obwiedni w metrach (co najmniej 1 m, by degeneracje nie psuły kamery). */
export function przekatna(o: ObwiedniaM): number {
  return Math.max(1, Math.hypot(o.max[0] - o.min[0], o.max[1] - o.min[1]));
}

/**
 * Kamera początkowa: od strony południowej lokalnej (+z), ok. 35° nad terenem, odległość tak,
 * by obwiednia (kula opisana) zmieściła się w węższym z kątów widzenia.
 */
export function kameraPoczatkowa(
  obwiednia: ObwiedniaM,
  fovStopnie: number,
  proporcja: number,
): UstawienieKamery {
  const przek = przekatna(obwiednia);
  const promien = przek / 2;
  const polowaPionowa = (fovStopnie * Math.PI) / 360;
  const polowaPozioma = Math.atan(Math.tan(polowaPionowa) * Math.max(proporcja, 0.1));
  const odleglosc = (promien / Math.sin(Math.min(polowaPionowa, polowaPozioma))) * 1.1;
  const cx = (obwiednia.min[0] + obwiednia.max[0]) / 2;
  const cy = (obwiednia.min[1] + obwiednia.max[1]) / 2;
  const cel: [number, number, number] = [cx, 0, cy === 0 ? 0 : -cy];
  const nachylenie = (NACHYLENIE_START * Math.PI) / 180;
  return {
    pozycja: [cel[0], odleglosc * Math.sin(nachylenie), cel[2] + odleglosc * Math.cos(nachylenie)],
    cel,
    minOdleglosc: MIN_ODLEGLOSC,
    maxOdleglosc: Math.max(3 * przek, 1.5 * odleglosc),
  };
}
