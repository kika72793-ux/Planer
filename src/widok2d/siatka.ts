import { formatujM } from '@/wspolne/jednostki';
import type { Kamera, Rozmiar } from './kamera';
import { ekranNaSwiat } from './kamera';

/** Najbliższa „ładna” długość (1, 2, 5 × 10^k mm, co najmniej 1 mm) nie mniejsza niż `mm`. */
export function ladnaDlugosc(mm: number): number {
  if (mm <= 1) return 1;
  const rzad = 10 ** Math.floor(Math.log10(mm));
  for (const m of [1, 2, 5, 10]) {
    if (m * rzad >= mm) return m * rzad;
  }
  /* c8 ignore next */
  return 10 * rzad;
}

/** Odstęp linii siatki (mm): najmniejsza ładna długość dająca co najmniej `minPx` pikseli. */
export function krokSiatki(skala: number, minPx = 16): number {
  return ladnaDlugosc(minPx / skala);
}

export interface LinieSiatki {
  krok: number;
  /** Współrzędne x linii pionowych i y linii poziomych (mm), w widocznym zakresie. */
  pionowe: number[];
  poziome: number[];
  /** Co która linia jest główna (grubsza): co 5 albo co 10 kroków. */
  glowneCo: number;
}

const wielokrotnosci = (od: number, doW: number, krok: number) => {
  const wynik: number[] = [];
  for (let v = Math.ceil(od / krok) * krok; v <= doW; v += krok) wynik.push(v);
  return wynik;
};

/** Linie siatki widoczne na ekranie. */
export function linieSiatki(k: Kamera, r: Rozmiar, minPx = 16): LinieSiatki {
  const krok = krokSiatki(k.skala, minPx);
  const [x0, y1] = ekranNaSwiat(k, r, [0, 0]);
  const [x1, y0] = ekranNaSwiat(k, r, [r.szerokosc, r.wysokosc]);
  const glowneCo = String(krok).startsWith('2') ? 5 : 10;
  return {
    krok,
    pionowe: wielokrotnosci(x0, x1, krok),
    poziome: wielokrotnosci(y0, y1, krok),
    glowneCo,
  };
}

export interface Podzialka {
  /** Długość odcinka w mm. */
  dlugosc: number;
  /** Długość na ekranie w px. */
  px: number;
  etykieta: string;
}

/** Podziałka liniowa: ładna długość o długości ekranowej ok. `celPx` (nie więcej). */
export function podzialka(skala: number, celPx = 120): Podzialka {
  let dlugosc = ladnaDlugosc(celPx / skala);
  if (dlugosc * skala > celPx && dlugosc > 1) {
    // ladnaDlugosc zaokrągla w górę — cofamy się o jeden „ładny” stopień.
    const rzad = 10 ** Math.floor(Math.log10(dlugosc));
    const m = dlugosc / rzad;
    dlugosc = m === 1 ? rzad / 2 : m === 2 ? rzad : 2 * rzad;
  }
  const etykieta =
    dlugosc >= 1000
      ? formatujM(dlugosc, 0)
      : dlugosc >= 10
        ? `${dlugosc / 10} cm`
        : `${dlugosc} mm`;
  return { dlugosc, px: dlugosc * skala, etykieta };
}
