/*
 * Łączność między kartami przeglądarki z Planerem (E23-10a, poprawka po recenzji etapu 23).
 * „Usuń wszystkie dane” w jednej karcie prosi pozostałe o zatrzymanie autozapisu i przeładowanie —
 * inaczej otwarte w nich połączenie IndexedDB blokuje usunięcie bazy, a ich zapis (także awaryjny,
 * przy `pagehide`) przywróciłby projekt. Moduł mały, bez zależności; nasłuch w kawałku `trwalosc`.
 */

import { ZDARZENIE_ZATRZYMAJ_AUTOZAPIS } from './zdarzeniaKart';

export const NAZWA_KANALU = 'planer';
/** Zdarzenie na `window`: zatrzymaj autozapis tej karty (obsługa w `main.tsx`). */
export { ZDARZENIE_ZATRZYMAJ_AUTOZAPIS };
const TYP_USUNIECIA = 'usun-dane';
const TYP_USUNIETO = 'usunieto-dane';
/**
 * Identyfikator tej karty. `BroadcastChannel` dostarcza wiadomość także innym obiektom kanału w tej samej
 * stronie, więc karta usuwająca dane przeładowałaby sama siebie — nadawcę rozpoznajemy po `od`.
 */
const ID_TEJ_KARTY = Math.random().toString(36).slice(2);

/** Zatrzymuje autozapis tej karty. */
export const zatrzymajAutozapisTejKarty = (): void =>
  void window.dispatchEvent(new Event(ZDARZENIE_ZATRZYMAJ_AUTOZAPIS));

/** Prosi inne karty o zatrzymanie autozapisu i przeładowanie; `false` — brak `BroadcastChannel`. */
export function poprosInneKartyOUsuniecie(idKarty: string = ID_TEJ_KARTY): boolean {
  return wyslij(TYP_USUNIECIA, idKarty);
}

/**
 * Po usunięciu danych: inne karty przeładowują się jeszcze raz (pierwsze przeładowanie mogło wczytać stary
 * projekt, zanim bazy zostały opróżnione — bez tego pokazywałyby i ponownie zapisywały usunięte dane).
 */
export function ogloszUsunieteDane(idKarty: string = ID_TEJ_KARTY): boolean {
  return wyslij(TYP_USUNIETO, idKarty);
}

function wyslij(typ: string, idKarty: string): boolean {
  if (typeof BroadcastChannel === 'undefined') return false;
  try {
    const kanal = new BroadcastChannel(NAZWA_KANALU);
    kanal.postMessage({ typ, od: idKarty });
    kanal.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * Ta karta słucha próśb z innych kart: zatrzymuje autozapis i przeładowuje się (połączenia IndexedDB
 * tej karty zamykają się przy zwalnianiu strony). Zwraca funkcję odpinającą.
 */
export function nasluchujInnychKart(
  przeladuj: () => void = () => location.reload(),
  zatrzymaj: () => void = zatrzymajAutozapisTejKarty,
  idKarty: string = ID_TEJ_KARTY,
): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  try {
    const kanal = new BroadcastChannel(NAZWA_KANALU);
    kanal.onmessage = (e: MessageEvent) => {
      const dane = e.data as { typ?: unknown; od?: unknown } | null;
      if (dane?.od === idKarty) return;
      if (dane?.typ === TYP_USUNIETO) return przeladuj();
      if (dane?.typ !== TYP_USUNIECIA) return;
      zatrzymaj();
      przeladuj();
    };
    return () => kanal.close();
  } catch {
    return () => {};
  }
}
