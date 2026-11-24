import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';
import { wyslijZdarzenie } from '@/uslugi/analityka';
import { wczytajBiezacy } from '@/zapis/autozapis';
import { ustawZrodloMigracji } from '@/zapis/plikLekki';

// Migracje (stare wersje autozapisu) doczytują się dopiero wtedy, gdy zapis ich wymaga (E15-06).
ustawZrodloMigracji(() => import('@/zapis/migracje'));

export interface Start {
  projekt: Projekt;
  /** Komunikat dla użytkownika albo null. */
  komunikat: string | null;
  /** Znacznik wczytanego autozapisu — do przekazania autozapisowi. */
  znacznik: string | null;
  /**
   * Czy wolno uruchomić autozapis. Fałsz, gdy odczyt pamięci się nie udał albo nie udało się
   * zachować kopii — nadpisanie mogłoby zniszczyć projekt użytkownika.
   */
  autozapisDozwolony: boolean;
  /** Projekt to przykład (demo), a nie projekt użytkownika wczytany z autozapisu. */
  przyklad: boolean;
}

/** Projekt na start: ostatni autozapis, a gdy go nie ma — demo. */
export async function projektStartowy(): Promise<Start> {
  const autozapis = await wczytajBiezacy();
  if (!autozapis.ok) {
    return {
      projekt: projektDemo(),
      komunikat: `${autozapis.blad.komunikat}. Otworzono projekt demo, a autozapis jest wyłączony, żeby niczego nie nadpisać. Odśwież stronę, aby spróbować ponownie, albo zapisz pracę do pliku.`,
      znacznik: null,
      autozapisDozwolony: false,
      przyklad: true,
    };
  }
  const { wczytany, znacznik, komunikat } = autozapis.wartosc;
  // „Nowy projekt” = start bez zapisanego projektu (nie wysyłamy nic poza rodzajem zdarzenia).
  if (!wczytany) wyslijZdarzenie('projekt-nowy');
  return {
    projekt: wczytany?.projekt ?? projektDemo(),
    komunikat,
    znacznik,
    autozapisDozwolony: true,
    przyklad: !wczytany,
  };
}
