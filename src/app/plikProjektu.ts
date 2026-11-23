import type { Magazyn } from '@/projekt/magazyn';
import type { Projekt } from '@/projekt/schemat';
import { utworzMigawke, wczytajMigawke, type PowodMigawki } from '@/zapis/autozapis';
import { bezHistorii } from '@/zapis/bezHistorii';

import { MAKS_ROZMIAR_PLIKU, wczytajTekst } from '@/zapis/plik';

/*
 * Otwieranie pliku projektu i przywracanie wersji z historii — osobny kawałek, doczytywany przy
 * pierwszym użyciu (poza budżetem JS startowego, E9-11b). Każda podmiana projektu najpierw
 * tworzy migawkę obecnego (CLAUDE.md: akcja nadpisująca projekt).
 */

/** Komunikat w panelu (informacja albo błąd ze szczegółami). */
export interface Komunikat {
  rodzaj: 'info' | 'blad';
  tresc: string;
  szczegoly?: string[];
  /** Przycisk w komunikacie (np. „Cofnij wstawienie”, E23-02b); po kliknięciu komunikat znika. */
  akcja?: { etykieta: string; wykonaj: () => void };
  /** Komunikat znika sam po tylu ms (bez przycisku „OK”); `role="status"`. */
  znikaPoMs?: number;
}

export interface Zaleznosci {
  magazyn: Magazyn;
  ustawKomunikat: (komunikat: Komunikat | null) => void;
}

const DOPISEK_KOPII = {
  'z-kopia': ' Poprzedni stan jest w historii wersji.',
  'bez-kopii': '',
} as const;

/**
 * Podmienia projekt, zostawiając kopię obecnego w historii wersji. Gdy kopii nie da się
 * zrobić (np. pamięć przeglądarki niedostępna), pyta o zgodę — bez niej nic nie zmienia.
 */
async function podmien(
  { magazyn }: Zaleznosci,
  nowy: Projekt,
  powod: PowodMigawki,
): Promise<'z-kopia' | 'bez-kopii' | 'anulowano'> {
  const obecny = magazyn.getState().historia.projekt;
  const kopia = await utworzMigawke(obecny, powod);
  if (
    !kopia.ok &&
    !(await (
      await import('./zgodaBezKopii')
    ).zapytajOBrakKopii(
      kopia.blad,
      'Kontynuować i zastąpić projekt? Poprzedniego stanu nie będzie w historii wersji.',
    ))
  ) {
    return 'anulowano';
  }
  magazyn.getState().wczytaj(nowy);
  return kopia.ok ? 'z-kopia' : 'bez-kopii';
}

export async function otworzPlik(plik: File, z: Zaleznosci): Promise<void> {
  if (plik.size > MAKS_ROZMIAR_PLIKU) {
    z.ustawKomunikat({ rodzaj: 'blad', tresc: 'Plik jest za duży, by był projektem działki' });
    return;
  }
  let tekst: string;
  try {
    tekst = await plik.text();
  } catch (e) {
    z.ustawKomunikat({
      rodzaj: 'blad',
      tresc: `Nie udało się odczytać pliku ${plik.name}`,
      szczegoly: [e instanceof Error ? e.message : String(e)],
    });
    return;
  }
  const wynik = wczytajTekst(tekst);
  if (!wynik.ok) {
    z.ustawKomunikat({
      rodzaj: 'blad',
      tresc: wynik.blad.komunikat,
      szczegoly: wynik.blad.szczegoly,
    });
    return;
  }
  if (wynik.wartosc.migracje.length > 0) await utworzMigawke(tekst, 'przed-migracja');
  const podmiana = await podmien(z, wynik.wartosc.projekt, 'przed-wczytaniem');
  if (podmiana === 'anulowano') return;
  z.ustawKomunikat({
    rodzaj: 'info',
    tresc: `Otwarto plik ${plik.name}.${DOPISEK_KOPII[podmiana]}`,
  });
}

export async function przywrocWersje(
  id: string,
  z: Zaleznosci & { zamknijHistorie: () => void },
): Promise<void> {
  const wynik = await wczytajMigawke(id);
  if (!wynik.ok) {
    z.ustawKomunikat({ rodzaj: 'blad', tresc: wynik.blad });
    return;
  }
  const podmiana = await podmien(z, wynik.wartosc.projekt, 'przed-przywroceniem');
  if (podmiana === 'anulowano') return;
  z.zamknijHistorie();
  z.ustawKomunikat({ rodzaj: 'info', tresc: `Przywrócono wersję.${DOPISEK_KOPII[podmiana]}` });
}

/**
 * „Przywróć” wariant (E22-11b, ADR-051 p. 5): odczyt wariantu (migracja i walidacja jak plik), migawka
 * `przed-przywroceniem-wariantu`, potem podmiana projektu jak przy otwarciu pliku (historia zmian
 * zaczyna się od pustej — wariant jest bez historii). Zwraca, czy projekt podmieniono.
 */
export async function przywrocWariant(id: string, nazwa: string, z: Zaleznosci): Promise<boolean> {
  const wynik = await (await import('@/zapis/warianty')).wczytajWariant(id);
  if (!wynik.ok) {
    z.ustawKomunikat({ rodzaj: 'blad', tresc: wynik.blad });
    return false;
  }
  const podmiana = await podmien(z, wynik.wartosc.projekt, 'przed-przywroceniem-wariantu');
  if (podmiana === 'anulowano') return false;
  z.ustawKomunikat({
    rodzaj: 'info',
    tresc: `Przywrócono wariant „${nazwa}”.${DOPISEK_KOPII[podmiana]}`,
  });
  return true;
}

/**
 * „Wyczyść historię zmian” (E23-06a, ADR-050 p. 4): migawka, potem ten sam projekt z `history: []`
 * (podmiana jak „Otwórz plik”; stos cofania i ponawiania kończy się). Zwraca, czy wyczyszczono.
 */
export async function wyczyscHistorie(z: Zaleznosci): Promise<boolean> {
  const obecny = z.magazyn.getState().historia.projekt;
  const wpisy = obecny.history.length;
  const podmiana = await podmien(z, bezHistorii(obecny), 'przed-wyczyszczeniem-historii');
  if (podmiana === 'anulowano') return false;
  z.ustawKomunikat({
    rodzaj: 'info',
    tresc: `Wyczyszczono historię zmian. Wpisów przed wyczyszczeniem: ${wpisy}. Cofnij i Ponów w tej sesji już nie działają; wcześniejszy stan przywrócisz z Historii wersji.`,
  });
  return true;
}
