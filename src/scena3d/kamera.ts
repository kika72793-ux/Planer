import type { Punkt } from '@/geometria/odcinki';
import type { Projekt } from '@/projekt/schemat';
import { obwiedniaSceny, punktNaScene, srodekSceny, type ObwiedniaM } from './uklad';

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

/** Wysokość oczu w kadrze od strony drogi, m. */
export const WYSOKOSC_OCZU_KADRU = 1.6;
/** O ile metrów za granicą (od strony drogi) stoi kamera kadru od drogi. */
const ODSUNIECIE_OD_GRANICY = 2;
/** Największy kąt od pionu w kadrze od drogi, stopnie (poniżej granicy orbity 85°). */
const MAKS_NACHYLENIE_KADRU = 84;

/**
 * Kadr z poziomu oczu (1,6 m) od strony boku drogi, patrzący na środek działki (E23-04b, dla E23-02b).
 * Kamera stoi 2 m za środkiem boku drogi; cel leży na ziemi w kierunku środka działki, nie dalej niż
 * pozwala granica nachylenia orbity (84° od pionu) — wtedy `OrbitControls` nie koryguje pozy.
 * Brak boku drogi w projekcie → `null` (kadr domyślny, `kameraPoczatkowa`).
 */
export function ustawKadrOdDrogi(
  projekt: Pick<Projekt, 'site'>,
  fovStopnie = 45,
  proporcja = 1,
): UstawienieKamery | null {
  const { boundary, road } = projekt.site;
  if (!road) return null;
  const srodek = srodekSceny(boundary);
  const p0 = boundary[road.edge];
  if (!p0) return null;
  // Indeks z modulo mieści się w tablicy (mamy co najmniej jeden bok).
  const p1 = boundary[(road.edge + 1) % boundary.length] as Punkt;
  const a = punktNaScene(p0, srodek);
  const b = punktNaScene(p1, srodek);
  const obw = obwiedniaSceny(boundary, srodek);
  const sx = (a[0] + b[0]) / 2;
  const sz = (a[2] + b[2]) / 2;
  // Środek działki w scenie: środek obwiedni (jak cel kamery początkowej).
  const cx = (obw.min[0] + obw.max[0]) / 2;
  const cz = -((obw.min[1] + obw.max[1]) / 2);
  let nx = -(b[2] - a[2]);
  let nz = b[0] - a[0];
  const dlugosc = Math.hypot(nx, nz);
  if (dlugosc === 0) return null;
  nx /= dlugosc;
  nz /= dlugosc;
  // Normalna ma wskazywać od działki (na zewnątrz, ku drodze).
  if (nx * (sx - cx) + nz * (sz - cz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  const px = sx + nx * ODSUNIECIE_OD_GRANICY;
  const pz = sz + nz * ODSUNIECIE_OD_GRANICY;
  let kx = cx - px;
  let kz = cz - pz;
  // Kamera stoi ≥ 2 m na zewnątrz od środka boku, który nie leży dalej od krawędzi niż środek: odległość > 0.
  const poziomo = Math.hypot(kx, kz);
  kx /= poziomo;
  kz /= poziomo;
  const dolna = WYSOKOSC_OCZU_KADRU * Math.tan((MAKS_NACHYLENIE_KADRU * Math.PI) / 180);
  const odlegloscCelu = Math.min(Math.max(poziomo, MIN_ODLEGLOSC), dolna);
  const domyslna = kameraPoczatkowa(obw, fovStopnie, proporcja);
  return {
    pozycja: [px, WYSOKOSC_OCZU_KADRU, pz],
    cel: [px + kx * odlegloscCelu, 0, pz + kz * odlegloscCelu],
    minOdleglosc: MIN_ODLEGLOSC,
    maxOdleglosc: domyslna.maxOdleglosc,
  };
}
