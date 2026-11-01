import type { Punkt } from '@/geometria/odcinki';
import { rzutObiektu, jestBudynkiem, maPolozenie } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import type { Mm, SetneStopnia } from '@/wspolne/jednostki';

/**
 * Podkłady — obrazy pomocnicze trzymane lokalnie w przeglądarce (nie w pliku projektu):
 * rzut wnętrza pod rzutem 2D i na podłodze w 3D oraz zdjęcie domu z zewnątrz w 3D.
 */

/** Obraz rzutu wnętrza. `pos` — środek obrazu (mm), `skala` — mm na piksel obrazu. */
export interface Podklad {
  id: string;
  /** Adres danych obrazu (data URL). */
  obraz: string;
  szerokoscPx: number;
  wysokoscPx: number;
  pos: Punkt;
  /** Obrót przeciwnie do ruchu wskazówek zegara w rzucie (setne stopnia). */
  rot: SetneStopnia;
  skala: number;
  przezroczystosc: number;
  widoczny: boolean;
}

/**
 * Zdjęcie domu z zewnątrz jako pionowa tablica. `pos` — środek dolnej krawędzi (mm),
 * `kierunek` — dokąd zwrócona jest przednia strona (kąt w rzucie, od wschodu, przeciwnie do
 * zegara; setne stopnia), `szerokosc` — szerokość tablicy (mm). Wysokość wynika z proporcji.
 */
export interface ZdjecieDomu {
  id: string;
  obraz: string;
  szerokoscPx: number;
  wysokoscPx: number;
  pos: Punkt;
  kierunek: SetneStopnia;
  szerokosc: Mm;
  widoczny: boolean;
}

export interface StanPodkladow {
  rzut: Podklad | null;
  zdjecie: ZdjecieDomu | null;
}

export const PUSTE_PODKLADY: StanPodkladow = { rzut: null, zdjecie: null };

/** Odsunięcie tablicy zdjęcia od lica ściany (mm). */
export const ODSUNIECIE_ZDJECIA: Mm = 50;
/** Wysokość podkładu nad terenem w 3D (mm). */
export const WYSOKOSC_PODKLADU: Mm = 5;

const radiany = (setne: SetneStopnia) => (setne * Math.PI) / 18_000;

/** Punkt obrazu (piksele, początek w lewym górnym rogu) → punkt świata (mm). */
export function obrazNaSwiat(p: Podklad, [u, v]: Punkt): Punkt {
  const dx = (u - p.szerokoscPx / 2) * p.skala;
  const dy = -(v - p.wysokoscPx / 2) * p.skala;
  const k = radiany(p.rot);
  const c = Math.cos(k);
  const s = Math.sin(k);
  return [p.pos[0] + dx * c - dy * s, p.pos[1] + dx * s + dy * c];
}

/**
 * Macierz SVG `[a, b, c, d, e, f]` obrazu w pikselach obrazu → ekran, dla podanej zamiany
 * punktu świata na ekran (z obrotem i skalą podkładu).
 */
export function macierzObrazu(
  p: Podklad,
  swiatNaEkran: (punkt: Punkt) => Punkt,
): [number, number, number, number, number, number] {
  const o = swiatNaEkran(obrazNaSwiat(p, [0, 0]));
  const x = swiatNaEkran(obrazNaSwiat(p, [1, 0]));
  const y = swiatNaEkran(obrazNaSwiat(p, [0, 1]));
  return [x[0] - o[0], x[1] - o[1], y[0] - o[0], y[1] - o[1], o[0], o[1]];
}

/**
 * Nowa skala (mm/px) po kalibracji: dwa punkty kliknięte na obrazie (mm świata, przy
 * dotychczasowej skali) są w rzeczywistości oddalone o `rzeczywista` mm.
 */
export function skalaPoKalibracji(
  skala: number,
  a: Punkt,
  b: Punkt,
  rzeczywista: Mm,
): number | null {
  const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (!(d > 0) || !(rzeczywista > 0) || !(skala > 0)) return null;
  return (skala * rzeczywista) / d;
}

/** Skala początkowa: obraz o podanej szerokości (mm) na szerokość w pikselach. */
export function skalaDlaSzerokosci(szerokoscPx: number, szerokoscMm: Mm): number {
  return szerokoscPx > 0 ? szerokoscMm / szerokoscPx : 1;
}

/** Wysokość tablicy zdjęcia (mm) z proporcji obrazu. */
export function wysokoscZdjecia(z: ZdjecieDomu): Mm {
  return Math.round((z.szerokosc * z.wysokoscPx) / Math.max(z.szerokoscPx, 1));
}

/** Boki budynku z numerami i opisem — do wyboru ściany pod zdjęcie. */
export function budynkiDoWyboru(obiekty: readonly Obiekt[]): Obiekt[] {
  return obiekty.filter((o) => maPolozenie(o) && jestBudynkiem(o));
}

/**
 * Środek ściany `bok` budynku i kierunek jej zewnętrznej normalnej (setne stopnia) —
 * miejsce na zdjęcie. Zewnętrzna strona wynika z położenia względem środka ciężkości rzutu.
 */
export function scianaDoZdjecia(
  obiekt: Obiekt,
  bok: number,
): { pos: Punkt; kierunek: SetneStopnia } | null {
  if (!maPolozenie(obiekt)) return null;
  const rzut = rzutObiektu(obiekt);
  const n = rzut.length;
  const a = rzut[bok];
  const b = rzut[(bok + 1) % Math.max(n, 1)];
  if (!a || !b || n < 3) return null;
  const sr: Punkt = [
    rzut.reduce((s, p) => s + p[0], 0) / n,
    rzut.reduce((s, p) => s + p[1], 0) / n,
  ];
  const mid: Punkt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let nx = b[1] - a[1];
  let ny = a[0] - b[0];
  if (nx * (mid[0] - sr[0]) + ny * (mid[1] - sr[1]) < 0) {
    nx = -nx;
    ny = -ny;
  }
  if (nx === 0 && ny === 0) return null;
  const kat = Math.round((Math.atan2(ny, nx) * 18_000) / Math.PI);
  return {
    pos: [Math.round(mid[0]), Math.round(mid[1])],
    kierunek: ((kat % 36_000) + 36_000) % 36_000,
  };
}

/** Środek dolnej krawędzi tablicy po odsunięciu od lica (mm świata). */
export function polozenieTablicy(z: ZdjecieDomu): Punkt {
  const k = radiany(z.kierunek);
  return [z.pos[0] + ODSUNIECIE_ZDJECIA * Math.cos(k), z.pos[1] + ODSUNIECIE_ZDJECIA * Math.sin(k)];
}
