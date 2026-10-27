import type { Punkt } from '@/geometria/odcinki';
import type { Obwiednia } from '@/geometria/wielokat';

/**
 * Kamera widoku 2D: który punkt świata (mm) jest na środku ekranu i ile pikseli przypada na
 * 1 mm. Oś y świata rośnie w górę, ekranu — w dół. Punkty przeliczamy na piksele w JS, a do
 * SVG trafiają już małe liczby — obraz jest ostry przy każdym przybliżeniu (bez transformacji
 * SVG z ogromnymi współrzędnymi).
 */
export interface Kamera {
  srodek: Punkt;
  /** Piksele na milimetr. */
  skala: number;
}

export interface Rozmiar {
  szerokosc: number;
  wysokosc: number;
}

/** Największe przybliżenie: 1 cm = 100 px. */
export const MAKS_SKALA = 10;
/** Najmniejsze przybliżenie: 10 km mieści się na 1000 px. */
export const MIN_SKALA = 1e-4;

const ogranicz = (skala: number) => Math.min(MAKS_SKALA, Math.max(MIN_SKALA, skala));

export function swiatNaEkran(k: Kamera, r: Rozmiar, p: Punkt): Punkt {
  return [
    r.szerokosc / 2 + (p[0] - k.srodek[0]) * k.skala,
    r.wysokosc / 2 - (p[1] - k.srodek[1]) * k.skala,
  ];
}

export function ekranNaSwiat(k: Kamera, r: Rozmiar, e: Punkt): Punkt {
  return [
    k.srodek[0] + (e[0] - r.szerokosc / 2) / k.skala,
    k.srodek[1] - (e[1] - r.wysokosc / 2) / k.skala,
  ];
}

/** Kamera, w której obwiednia mieści się w ekranie z marginesem (px) z każdej strony. */
export function dopasuj(o: Obwiednia, r: Rozmiar, margines = 40): Kamera {
  const szer = Math.max(o.max[0] - o.min[0], 1);
  const wys = Math.max(o.max[1] - o.min[1], 1);
  const skala = Math.min((r.szerokosc - 2 * margines) / szer, (r.wysokosc - 2 * margines) / wys);
  return {
    srodek: [(o.min[0] + o.max[0]) / 2, (o.min[1] + o.max[1]) / 2],
    skala: ogranicz(skala > 0 ? skala : MIN_SKALA),
  };
}

/** Przybliża o `wspolczynnik` tak, żeby punkt ekranu `wokol` pozostał nad tym samym punktem świata. */
export function przybliz(k: Kamera, r: Rozmiar, wspolczynnik: number, wokol: Punkt): Kamera {
  const skala = ogranicz(k.skala * wspolczynnik);
  const punkt = ekranNaSwiat(k, r, wokol);
  return {
    skala,
    srodek: [
      punkt[0] - (wokol[0] - r.szerokosc / 2) / skala,
      punkt[1] + (wokol[1] - r.wysokosc / 2) / skala,
    ],
  };
}

/** Przesuwa obraz o (dx, dy) pikseli ekranu. */
export function przesun(k: Kamera, dx: number, dy: number): Kamera {
  return { ...k, srodek: [k.srodek[0] - dx / k.skala, k.srodek[1] + dy / k.skala] };
}
