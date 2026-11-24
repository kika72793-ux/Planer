import type { Punkt } from '@/geometria/odcinki';
import { obwiednia, odlegloscOdBrzegu, polozeniePunktu, type Wielokat } from '@/geometria/wielokat';

/**
 * Miejsce etykiety budynku o obrysie wielokątnym (E2-11): dla obrysu wklęsłego („L”) środek
 * obwiedni może leżeć w wycięciu albo na jego brzegu, więc etykietę stawiamy w przybliżonym
 * biegunie niedostępności — punkcie wewnątrz obrysu najdalszym od jego brzegu. Funkcja czysta,
 * w mm świata.
 */

export interface MiejsceEtykiety {
  punkt: Punkt;
  /** Promień największego koła o środku w `punkt`, mieszczącego się w obrysie (mm). */
  promien: number;
}

/** Odległość ze znakiem: dodatnia wewnątrz wielokąta, ujemna na zewnątrz. */
export function odlegloscZeZnakiem(p: Punkt, w: Wielokat): number {
  const d = odlegloscOdBrzegu(p, w);
  return polozeniePunktu(p, w) === 'na-zewnatrz' ? -d : d;
}

interface Komorka {
  x: number;
  y: number;
  /** Połowa boku komórki. */
  h: number;
  d: number;
  /** Górne ograniczenie odległości w całej komórce. */
  maks: number;
}

/**
 * Odległość punktu od brzegu wielokąta w głąb, pomniejszona o bliskość przeszkód (E23-09a):
 * punkt na przeszkodzie albo przy niej ma wynik mały lub ujemny. Funkcja 1-lipschitzowska,
 * więc ograniczenie `d + h·√2` komórki pozostaje prawdziwe.
 */
const odlegloscZPrzeszkodami = (p: Punkt, w: Wielokat, przeszkody: readonly Wielokat[]): number => {
  let d = odlegloscZeZnakiem(p, w);
  for (const o of przeszkody) d = Math.min(d, -odlegloscZeZnakiem(p, o));
  return d;
};

const komorka = (
  x: number,
  y: number,
  h: number,
  w: Wielokat,
  przeszkody: readonly Wielokat[],
): Komorka => {
  const d = odlegloscZPrzeszkodami([x, y], w, przeszkody);
  return { x, y, h, d, maks: d + h * Math.SQRT2 };
};

/**
 * Odległość środka koła od najbliższej przeszkody (mm): ujemna, gdy punkt leży na przeszkodzie.
 * `+∞`, gdy przeszkód brak.
 */
export function odlegloscOdPrzeszkod(p: Punkt, przeszkody: readonly Wielokat[]): number {
  let d = Number.POSITIVE_INFINITY;
  for (const o of przeszkody) d = Math.min(d, -odlegloscZeZnakiem(p, o));
  return d;
}

/**
 * Biegun niedostępności wielokąta prostego z dokładnością `dokladnosc` mm (wynik: najlepszy
 * znaleziony punkt, jego odległość od brzegu jest o mniej niż `dokladnosc` od optymalnej).
 * Wynik deterministyczny; przy remisie wygrywa komórka przeglądana wcześniej. `przeszkody`
 * (np. schody) — koło ma też omijać ich wnętrza i brzegi: etykieta nie leży wtedy na schodach.
 */
export function miejsceEtykiety(
  w: Wielokat,
  dokladnosc = 5,
  przeszkody: readonly Wielokat[] = [],
): MiejsceEtykiety {
  const { min, max } = obwiednia(w);
  const szer = max[0] - min[0];
  const wys = max[1] - min[1];
  const bok = Math.min(szer, wys);
  const centrum = komorka((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, 0, w, przeszkody);
  if (bok <= 0) return { punkt: [centrum.x, centrum.y], promien: 0 };
  let najlepsza = centrum;
  const kolejka: Komorka[] = [];
  const h0 = bok / 2;
  for (let x = min[0]; x < max[0]; x += bok) {
    for (let y = min[1]; y < max[1]; y += bok)
      kolejka.push(komorka(x + h0, y + h0, h0, w, przeszkody));
  }
  for (const k of kolejka) if (k.d > najlepsza.d) najlepsza = k;
  while (kolejka.length > 0) {
    // Komórka o największym ograniczeniu (lista mała — wystarcza liniowe szukanie).
    let i = 0;
    for (let j = 1; j < kolejka.length; j++) {
      if ((kolejka[j] as Komorka).maks > (kolejka[i] as Komorka).maks) i = j;
    }
    const k = kolejka.splice(i, 1)[0] as Komorka;
    if (k.maks - najlepsza.d <= dokladnosc) continue;
    const h = k.h / 2;
    for (const [dx, dy] of [
      [-h, -h],
      [h, -h],
      [-h, h],
      [h, h],
    ] as const) {
      const c = komorka(k.x + dx, k.y + dy, h, w, przeszkody);
      if (c.d > najlepsza.d) najlepsza = c;
      if (c.maks - najlepsza.d > dokladnosc) kolejka.push(c);
    }
  }
  return { punkt: [najlepsza.x, najlepsza.y], promien: Math.max(0, najlepsza.d) };
}

/**
 * Miejsce etykiety pomieszczenia z omijaniem przeszkód (E23-09a; UX p. 18: etykieta nie leży
 * na schodach). Gdy największe koło pomieszczenia nie dotyka przeszkód — wynik jak
 * `miejsceEtykiety`; w przeciwnym razie największe koło w pomieszczeniu poza przeszkodami
 * (promień 0 — brak wolnego miejsca).
 */
export function miejsceEtykietyPozaPrzeszkodami(
  w: Wielokat,
  przeszkody: readonly Wielokat[],
): MiejsceEtykiety {
  const m = miejsceEtykiety(w);
  if (przeszkody.length === 0 || odlegloscOdPrzeszkod(m.punkt, przeszkody) >= m.promien) return m;
  return miejsceEtykiety(w, 5, przeszkody);
}
