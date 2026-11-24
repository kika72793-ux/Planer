import type { Projekt } from '@/projekt/schemat';

/*
 * Projekt bez historii zmian (E23-06a, ADR-050 p. 4). To NIE jest operacja: `history` jest
 * dziennikiem operacji, a łatki cofania odwołują się do jego indeksów. Czyszczenie historii to
 * podmiana projektu (po migawce), tak jak „Otwórz plik”. Żadna inna część projektu się nie zmienia;
 * `history: []` jest poprawne w każdej wersji schematu (bez nowej `schemaVersion`).
 */

/** Propozycja wyczyszczenia historii: więcej wpisów niż to albo tekst większy niż `PROG_ROZMIARU`. */
export const PROG_WPISOW_HISTORII = 2000;
export const PROG_ROZMIARU_HISTORII = 2_000_000;

export function bezHistorii(projekt: Projekt): Projekt {
  return { ...projekt, history: [] };
}

/** Czy warto zaproponować wyczyszczenie (rozmiar = długość zwartego tekstu projektu, znaki). */
export function czyProponowacCzyszczenie(wpisy: number, rozmiar: number): boolean {
  return wpisy > PROG_WPISOW_HISTORII || rozmiar > PROG_ROZMIARU_HISTORII;
}

/*
 * Preferencja urządzenia (nie projekt): „Zapisz plik” bez historii zmian. Domyślnie wyłączona — plik jak
 * dotąd, z historią. Własny dostęp do `localStorage` (bez importu `preferencje`, które trafiłoby do
 * wspólnego kawałka startowego — budżet JS startowego, ADR-021).
 */ export const KLUCZ_PLIK_BEZ_HISTORII = 'planer-dzialki:plik-bez-historii';

function pamiec(): Pick<Storage, 'getItem' | 'setItem'> | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

export function plikBezHistorii(): boolean {
  try {
    return pamiec()?.getItem(KLUCZ_PLIK_BEZ_HISTORII) === '1';
  } catch {
    return false;
  }
}

export function ustawPlikBezHistorii(wartosc: boolean): void {
  try {
    pamiec()?.setItem(KLUCZ_PLIK_BEZ_HISTORII, wartosc ? '1' : '0');
  } catch {
    // Brak pamięci preferencji — wybór obowiązuje do końca sesji tylko w oknie, które go pokazało.
  }
}
