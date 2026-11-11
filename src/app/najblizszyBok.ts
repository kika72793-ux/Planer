import { odlegloscOdBoku } from '@/projekt/odleglosci';
import type { Dzialka, Obiekt } from '@/projekt/schemat';

/** Bok granicy najbliższy obiektowi — domyślny wybór w polu odległości. */
export function najblizszyBok(o: Obiekt, granica: Dzialka['boundary']): number {
  let najlepszy = 0;
  let dMin = Infinity;
  granica.forEach((_, i) => {
    const d = odlegloscOdBoku(o, granica, i)?.odleglosc ?? Infinity;
    if (d < dMin) {
      dMin = d;
      najlepszy = i;
    }
  });
  return najlepszy;
}
