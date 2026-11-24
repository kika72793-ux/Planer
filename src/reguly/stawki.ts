import { regulyNaDzien } from './naDzien';
import type { PodstawaPrawna } from './ocena';
import type { Zestaw } from './schemat';
import { opisPodstawy } from './zestaw';

/**
 * Stawki VAT dla kosztorysu (E17-01d, ADR-042). Kosztorys odwołuje się do stawki kluczem
 * (`vat-podstawowa`, `vat-obnizona-budownictwo`); wartość w punktach bazowych pochodzi
 * wyłącznie z reguły rodzaju `stawka-vat` zestawu `reguly/VAT.json`, porównanej z tekstem
 * jednolitym. Inaczej — „brak danych — wpisz stawkę” i stawkę wpisuje użytkownik.
 * Żadnych stawek w kodzie. Funkcja nie rozstrzyga, czy stawka obniżona przysługuje — podaje
 * warunek i próg z reguły.
 */

/** Komunikat dla interfejsu, gdy stawki nie wpisano z tekstu jednolitego. */
export const BRAK_DANYCH_STAWKI = 'brak danych — wpisz stawkę';

/** Nazwy progów reguły `stawka-vat` (`rodzaje.ts`). */
const PROG_STAWKI = 'stawka';
const PROG_POWIERZCHNI = 'powierzchnia-uzytkowa-maks';

export type PowodBrakuStawki =
  /** Klucz jest w `doUzupelnienia` — czeka na tekst jednolity. */
  | 'do-uzupelnienia'
  /** Reguła istnieje, ale nie obowiązuje w danym dniu. */
  | 'nie-obowiazuje'
  /** Reguła obowiązuje, ale nie porównano jej z tekstem jednolitym — nie liczymy z niej. */
  | 'niezweryfikowana'
  /** Klucza nie ma ani w regułach, ani w `doUzupelnienia`. */
  | 'nieznany-klucz';

interface ZestawStawki {
  id: string;
  wersja: string;
  stanPrawnyNa: string | null;
}

export type InformacjaOStawce =
  | {
      status: 'znana';
      klucz: string;
      /** Punkty bazowe (0…10 000) — z danych reguły. */
      stawkaBp: number;
      /** Warunek stosowania (tekst z reguły), jeśli reguła go podaje. */
      warunek?: string;
      /** Próg powierzchni użytkowej w mm², jeśli reguła go podaje. */
      powierzchniaUzytkowaMaksMm2?: number;
      podstawa: PodstawaPrawna;
      regulaId: string;
      zestaw: ZestawStawki;
    }
  | {
      status: 'brak-danych';
      klucz: string;
      komunikat: typeof BRAK_DANYCH_STAWKI;
      powod: PowodBrakuStawki;
      zestaw: ZestawStawki;
    };

/**
 * Stawka VAT `klucz` w dniu `dzien` (RRRR-MM-DD): wartość w punktach bazowych z podstawą
 * prawną albo „brak danych — wpisz stawkę”. Niepoprawna data to błąd programisty (wyjątek
 * z `regulyNaDzien`).
 */
export function informacjaOStawce(zestaw: Zestaw, klucz: string, dzien: string): InformacjaOStawce {
  const zestawWyniku = { id: zestaw.id, wersja: zestaw.wersja, stanPrawnyNa: zestaw.stanPrawnyNa };
  const brak = (powod: PowodBrakuStawki): InformacjaOStawce => ({
    status: 'brak-danych',
    klucz,
    komunikat: BRAK_DANYCH_STAWKI,
    powod,
    zestaw: zestawWyniku,
  });
  const regula = regulyNaDzien(zestaw, dzien).find(
    (r) => r.klucz === klucz && r.rodzaj === 'stawka-vat',
  );
  if (regula === undefined) {
    if (zestaw.reguly.some((r) => r.klucz === klucz && r.rodzaj === 'stawka-vat')) {
      return brak('nie-obowiazuje');
    }
    return brak(
      zestaw.doUzupelnienia.some((d) => d.klucz === klucz) ? 'do-uzupelnienia' : 'nieznany-klucz',
    );
  }
  if (regula.weryfikacja.status === 'niezweryfikowana') return brak('niezweryfikowana');
  // Schemat (`bledyRodzaju`) gwarantuje próg `stawka` w punktach bazowych.
  const stawka = regula.progi.find((p) => p.nazwa === PROG_STAWKI) as { wartosc: number };
  const powierzchnia = regula.progi.find((p) => p.nazwa === PROG_POWIERZCHNI);
  const warunek = regula.warunki.warunek;
  return {
    status: 'znana',
    klucz,
    stawkaBp: stawka.wartosc,
    ...(typeof warunek === 'string' && { warunek }),
    ...(powierzchnia !== undefined && { powierzchniaUzytkowaMaksMm2: powierzchnia.wartosc }),
    podstawa: {
      opis: opisPodstawy(regula),
      cytat: regula.cytat,
      akt: regula.akt,
      nazwaReguly: regula.nazwa,
    },
    regulaId: regula.id,
    zestaw: zestawWyniku,
  };
}
