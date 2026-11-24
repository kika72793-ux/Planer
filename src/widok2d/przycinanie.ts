import type { Punkt } from '@/geometria/odcinki';
import type { Rozmiar } from './kamera';

/**
 * Przycinanie do prostokąta widoku (w pikselach ekranu). Rasteryzer przeglądarki liczy na
 * float32 — przy współrzędnych rzędu 10⁷ px (bok 1 km przy 1 cm = 100 px) traci rozdzielczość
 * i krawędzie drgają. Do SVG trafiają więc tylko fragmenty w widoku (z marginesem).
 */

export interface Prostokat {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Margines poza widokiem (px) — krawędzie przycięcia nie są widoczne, a grubsze linie się nie urywają. */
export const MARGINES_PRZYCIECIA = 100;

export function prostokatWidoku(r: Rozmiar, margines = MARGINES_PRZYCIECIA): Prostokat {
  return { x0: -margines, y0: -margines, x1: r.szerokosc + margines, y1: r.wysokosc + margines };
}

type Krawedz = {
  wewnatrz: (p: Punkt) => boolean;
  przeciecie: (a: Punkt, b: Punkt) => Punkt;
};

function krawedzie(r: Prostokat): Krawedz[] {
  const naX =
    (x: number) =>
    (a: Punkt, b: Punkt): Punkt => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
  const naY =
    (y: number) =>
    (a: Punkt, b: Punkt): Punkt => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
  return [
    { wewnatrz: (p) => p[0] >= r.x0, przeciecie: naX(r.x0) },
    { wewnatrz: (p) => p[0] <= r.x1, przeciecie: naX(r.x1) },
    { wewnatrz: (p) => p[1] >= r.y0, przeciecie: naY(r.y0) },
    { wewnatrz: (p) => p[1] <= r.y1, przeciecie: naY(r.y1) },
  ];
}

/**
 * Sutherland–Hodgman: część wielokąta wewnątrz prostokąta. Dla wielokąta wklęsłego wynik może
 * mieć odcinki wzdłuż brzegu prostokąta — leżą w marginesie, poza widokiem.
 */
export function przytnijWielokat(w: readonly Punkt[], r: Prostokat): Punkt[] {
  let wynik: Punkt[] = [...w];
  for (const { wewnatrz, przeciecie } of krawedzie(r)) {
    const wejscie = wynik;
    wynik = [];
    wejscie.forEach((p, i) => {
      const poprzedni = wejscie[(i - 1 + wejscie.length) % wejscie.length] as Punkt;
      if (wewnatrz(p)) {
        if (!wewnatrz(poprzedni)) wynik.push(przeciecie(poprzedni, p));
        wynik.push(p);
      } else if (wewnatrz(poprzedni)) {
        wynik.push(przeciecie(poprzedni, p));
      }
    });
    if (wynik.length === 0) break;
  }
  return wynik;
}

/** Liang–Barsky: część odcinka wewnątrz prostokąta albo null. */
export function przytnijOdcinek(a: Punkt, b: Punkt, r: Prostokat): [Punkt, Punkt] | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  const warunki: [number, number][] = [
    [-dx, a[0] - r.x0],
    [dx, r.x1 - a[0]],
    [-dy, a[1] - r.y0],
    [dy, r.y1 - a[1]],
  ];
  for (const [p, q] of warunki) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [
    [a[0] + t0 * dx, a[1] + t0 * dy],
    [a[0] + t1 * dx, a[1] + t1 * dy],
  ];
}

/**
 * Łamana otwarta przycięta do prostokąta: widoczne kawałki (każdy to łamana). Odcinek
 * wychodzący z widoku i wracający dzieli łamaną na osobne kawałki.
 */
export function przytnijLamana(punkty: readonly Punkt[], r: Prostokat): Punkt[][] {
  const kawalki: Punkt[][] = [];
  /** Czy ostatni kawałek kończy się na poprzednim punkcie łamanej (bez przycięcia). */
  let ciagly = false;
  for (let i = 1; i < punkty.length; i++) {
    const a = punkty[i - 1] as Punkt;
    const b = punkty[i] as Punkt;
    const o = przytnijOdcinek(a, b, r);
    if (!o) {
      ciagly = false;
      continue;
    }
    const doKonca = czyWProstokacie(b, r);
    // Punkty łamanej w widoku bierzemy dokładnie (bez błędu zaokrąglenia z przycinania).
    const koniec: Punkt = doKonca ? [b[0], b[1]] : o[1];
    const ostatni = kawalki.at(-1);
    if (ciagly && ostatni && czyWProstokacie(a, r)) ostatni.push(koniec);
    else kawalki.push([czyWProstokacie(a, r) ? [a[0], a[1]] : o[0], koniec]);
    ciagly = doKonca;
  }
  return kawalki;
}

export function czyWProstokacie(p: Punkt, r: Prostokat): boolean {
  return p[0] >= r.x0 && p[0] <= r.x1 && p[1] >= r.y0 && p[1] <= r.y1;
}
