import { wczytajTekstZ, type BladWczytania, type WczytanyProjekt } from './plikLekki';
import type { Wynik } from '@/wspolne/wynik';
import { migruj } from './migracje';

export {
  MAKS_ROZMIAR_PLIKU,
  nazwaPliku,
  ROZSZERZENIE,
  serializuj,
  type BladWczytania,
  type WczytanyProjekt,
} from './plikLekki';

/**
 * Wczytuje projekt z tekstu: parsuje JSON, migruje do aktualnej wersji i waliduje.
 * Nigdy nie rzuca wyjątku — uszkodzony plik daje czytelny komunikat.
 */
export function wczytajTekst(tekst: string): Wynik<WczytanyProjekt, BladWczytania> {
  return wczytajTekstZ(tekst, migruj);
}
