import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';
import { wczytajBiezacy } from '@/zapis/autozapis';

export interface Start {
  projekt: Projekt;
  /** Komunikat dla użytkownika, gdy autozapisu nie dało się użyć. */
  komunikat: string | null;
}

/** Projekt na start: ostatni autozapis, a gdy go nie ma lub jest uszkodzony — demo. */
export async function projektStartowy(): Promise<Start> {
  const autozapis = await wczytajBiezacy();
  if (!autozapis.ok) {
    return {
      projekt: projektDemo(),
      komunikat: `${autozapis.blad}. Otworzono projekt demo; poprzedni stan jest w historii wersji.`,
    };
  }
  if (!autozapis.wartosc) return { projekt: projektDemo(), komunikat: null };
  const { projekt, migracje } = autozapis.wartosc;
  return {
    projekt,
    komunikat:
      migracje.length > 0
        ? 'Projekt zaktualizowano do nowej wersji aplikacji. Kopia sprzed aktualizacji jest w historii wersji.'
        : null,
  };
}
