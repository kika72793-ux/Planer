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
function odlegloscZeZnakiem(p: Punkt, w: Wielokat): number {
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

const komorka = (x: number, y: number, h: number, w: Wielokat): Komorka => {
  const d = odlegloscZeZnakiem([x, y], w);
  return { x, y, h, d, maks: d + h * Math.SQRT2 };
};

/**
 * Biegun niedostępności wielokąta prostego z dokładnością `dokladnosc` mm (wynik: najlepszy
 * znaleziony punkt, jego odległość od brzegu jest o mniej niż `dokladnosc` od optymalnej).
 * Wynik deterministyczny; przy remisie wygrywa komórka przeglądana wcześniej.
 */
export function miejsceEtykiety(w: Wielokat, dokladnosc = 5): MiejsceEtykiety {
  const { min, max } = obwiednia(w);
  const szer = max[0] - min[0];
  const wys = max[1] - min[1];
  const bok = Math.min(szer, wys);
  const centrum = komorka((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, 0, w);
  if (bok <= 0) return { punkt: [centrum.x, centrum.y], promien: 0 };
  let najlepsza = centrum;
  const kolejka: Komorka[] = [];
  const h0 = bok / 2;
  for (let x = min[0]; x < max[0]; x += bok) {
    for (let y = min[1]; y < max[1]; y += bok) kolejka.push(komorka(x + h0, y + h0, h0, w));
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
      const c = komorka(k.x + dx, k.y + dy, h, w);
      if (c.d > najlepsza.d) najlepsza = c;
      if (c.maks - najlepsza.d > dokladnosc) kolejka.push(c);
    }
  }
  return { punkt: [najlepsza.x, najlepsza.y], promien: Math.max(0, najlepsza.d) };
}
