import {
  czyWyrazenie,
  formatujM,
  MAKS_WPISANA_DLUGOSC,
  parsujDlugosc,
  parsujKat,
} from '@/wspolne/jednostki';
import type { Wynik } from '@/wspolne/wynik';

/**
 * Parsowanie pól długości i kąta z wyrażeniami (E23-09b): zwykła liczba od razu, wyrażenie przez
 * parser doczytywany przy pierwszym użyciu (poza startem; jedno miejsce `import()` dla obu pól).
 */
export function parsujLeniwie(t: string, kat: boolean): Wynik<number> | Promise<Wynik<number>> {
  if (!czyWyrazenie(t)) return kat ? parsujKat(t) : parsujDlugosc(t);
  return import('@/wspolne/wyrazenia').then((m) =>
    kat ? m.liczKat(t) : m.liczDlugosc(t, MAKS_WPISANA_DLUGOSC, formatujM(MAKS_WPISANA_DLUGOSC, 0)),
  );
}
