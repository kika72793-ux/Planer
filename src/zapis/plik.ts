import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { opiszBledy, ProjektSchemat, type Projekt } from '@/projekt/schemat';
import { migruj } from './migracje';

export const ROZSZERZENIE = '.planer.json';

/** Większe pliki odrzucamy od razu — projekt działki ma kilkadziesiąt kB. */
export const MAKS_ROZMIAR_PLIKU = 20 * 1024 * 1024;

export interface BladWczytania {
  komunikat: string;
  szczegoly: string[];
}

export interface WczytanyProjekt {
  projekt: Projekt;
  /** Wersje schematu, z których plik zmigrowano. Pusta — plik był aktualny. */
  migracje: number[];
}

/** Zapis projektu jako tekst JSON (czytelny, stabilny układ pól). */
export function serializuj(projekt: Projekt): string {
  return `${JSON.stringify(projekt, null, 2)}\n`;
}

/** Nazwa pliku do pobrania, np. „dzialka-141201_1.0001.4769-2026-10-27.planer.json”. */
export function nazwaPliku(projekt: Projekt, data: Date = new Date()): string {
  const dzien = data.toISOString().slice(0, 10);
  const dzialka = (projekt.site.parcelId ?? 'projekt').replace(/[^\w.-]+/g, '_');
  return `dzialka-${dzialka}-${dzien}${ROZSZERZENIE}`;
}

/**
 * Wczytuje projekt z tekstu: parsuje JSON, migruje do aktualnej wersji i waliduje.
 * Nigdy nie rzuca wyjątku — uszkodzony plik daje czytelny komunikat.
 */
export function wczytajTekst(tekst: string): Wynik<WczytanyProjekt, BladWczytania> {
  if (tekst.length > MAKS_ROZMIAR_PLIKU) {
    return porazka({ komunikat: 'Plik jest za duży, by był projektem działki', szczegoly: [] });
  }
  let dane: unknown;
  try {
    dane = JSON.parse(tekst);
  } catch (e) {
    return porazka({
      komunikat: 'Plik jest uszkodzony — to nie jest poprawny JSON',
      szczegoly: [e instanceof Error ? e.message : String(e)],
    });
  }
  const migracja = migruj(dane);
  if (!migracja.ok) return porazka({ komunikat: migracja.blad, szczegoly: [] });
  const walidacja = ProjektSchemat.safeParse(migracja.wartosc.dane);
  if (!walidacja.success) {
    return porazka({
      komunikat: 'Plik zawiera błędne dane projektu',
      szczegoly: opiszBledy(walidacja.error),
    });
  }
  return sukces({ projekt: walidacja.data, migracje: migracja.wartosc.zastosowane });
}
