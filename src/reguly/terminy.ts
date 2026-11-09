import { regulyNaDzien } from './naDzien';
import type { PodstawaPrawna } from './ocena';
import type { Zestaw } from './schemat';
import { opisPodstawy } from './zestaw';

/**
 * Terminy ustawowe dla harmonogramu budowy (E16-01d, ADR-041). Proces (`dane/budowa/proces.json`)
 * odwołuje się do nich kluczem `{ zestaw, klucz, prog? }`; liczba dni pochodzi wyłącznie z reguły
 * rodzaju `termin-ustawowy` z cytatem i podstawą. Bez takiej reguły — „brak danych”.
 * Żadnych terminów w kodzie.
 */

/** Komunikat dla interfejsu, gdy termin nie jest wpisany z tekstu jednolitego. */
export const BRAK_DANYCH_TERMINU = 'brak danych — sprawdź w urzędzie';

/** Domyślna nazwa progu reguły `termin-ustawowy` (`rodzaje.ts`). */
const PROG_TERMINU = 'termin';

export type PowodBrakuTerminu =
  /** Klucz jest w `doUzupelnienia` — czeka na tekst jednolity. */
  | 'do-uzupelnienia'
  /** Reguła istnieje, ale nie obowiązuje w danym dniu. */
  | 'nie-obowiazuje'
  /** Klucza nie ma ani w regułach, ani w `doUzupelnienia` (błąd danych procesu). */
  | 'nieznany-klucz'
  /** Reguła obowiązuje, lecz nie ma progu o tej nazwie w dniach. */
  | 'nieznany-prog';

interface ZestawTerminu {
  id: string;
  wersja: string;
  stanPrawnyNa: string | null;
}

export type InformacjaOTerminie =
  | {
      status: 'znany';
      klucz: string;
      /** Dni kalendarzowe — z danych reguły. */
      dni: number;
      podstawa: PodstawaPrawna;
      regulaId: string;
      /** Reguła nie została porównana z tekstem jednolitym. */
      wymagaSprawdzenia: boolean;
      zestaw: ZestawTerminu;
    }
  | {
      status: 'brak-danych';
      klucz: string;
      komunikat: typeof BRAK_DANYCH_TERMINU;
      powod: PowodBrakuTerminu;
      zestaw: ZestawTerminu;
    };

/**
 * Termin ustawowy `klucz` w dniu `dzien` (RRRR-MM-DD): wartość z podstawą prawną albo
 * „brak danych — sprawdź w urzędzie”. `prog` — nazwa progu z odwołania (domyślnie `termin`).
 */
export function informacjaOTerminie(
  zestaw: Zestaw,
  klucz: string,
  dzien: string,
  prog: string = PROG_TERMINU,
): InformacjaOTerminie {
  const zestawWyniku = { id: zestaw.id, wersja: zestaw.wersja, stanPrawnyNa: zestaw.stanPrawnyNa };
  const brak = (powod: PowodBrakuTerminu): InformacjaOTerminie => ({
    status: 'brak-danych',
    klucz,
    komunikat: BRAK_DANYCH_TERMINU,
    powod,
    zestaw: zestawWyniku,
  });
  const regula = regulyNaDzien(zestaw, dzien).find(
    (r) => r.klucz === klucz && r.rodzaj === 'termin-ustawowy',
  );
  if (regula === undefined) {
    if (zestaw.reguly.some((r) => r.klucz === klucz && r.rodzaj === 'termin-ustawowy')) {
      return brak('nie-obowiazuje');
    }
    return brak(
      zestaw.doUzupelnienia.some((d) => d.klucz === klucz) ? 'do-uzupelnienia' : 'nieznany-klucz',
    );
  }
  const p = regula.progi.find((x) => x.nazwa === prog && x.jednostka === 'dni');
  if (p === undefined) return brak('nieznany-prog');
  return {
    status: 'znany',
    klucz,
    dni: p.wartosc,
    podstawa: {
      opis: opisPodstawy(regula),
      cytat: regula.cytat,
      akt: regula.akt,
      nazwaReguly: regula.nazwa,
    },
    regulaId: regula.id,
    wymagaSprawdzenia: regula.weryfikacja.status === 'niezweryfikowana',
    zestaw: zestawWyniku,
  };
}

/** Czy odwołanie da się rozwiązać (klucz znany zestawowi — regułą albo w `doUzupelnienia`). */
export function odwolanieTerminuRozwiazywalne(zestaw: Zestaw, klucz: string): boolean {
  return (
    zestaw.reguly.some((r) => r.klucz === klucz && r.rodzaj === 'termin-ustawowy') ||
    zestaw.doUzupelnienia.some((d) => d.klucz === klucz)
  );
}
