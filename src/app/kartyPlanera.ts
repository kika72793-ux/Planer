/*
 * Łączność między kartami przeglądarki z Planerem (E23-10a, poprawka po recenzji etapu 23).
 * „Usuń wszystkie dane” w jednej karcie prosi pozostałe o zatrzymanie autozapisu i przeładowanie —
 * inaczej otwarte w nich połączenie IndexedDB blokuje usunięcie bazy, a ich zapis (także awaryjny,
 * przy `pagehide`) przywróciłby projekt. Moduł mały, bez zależności; nasłuch w kawałku `trwalosc`.
 */

export const NAZWA_KANALU = 'planer';
/** Zdarzenie na `window`: zatrzymaj autozapis tej karty (obsługa w `main.tsx`). */
export const ZDARZENIE_ZATRZYMAJ_AUTOZAPIS = 'planer:zatrzymaj-autozapis';
const TYP_USUNIECIA = 'usun-dane';

/** Zatrzymuje autozapis tej karty. */
export const zatrzymajAutozapisTejKarty = (): void =>
  void window.dispatchEvent(new Event(ZDARZENIE_ZATRZYMAJ_AUTOZAPIS));

/** Prosi inne karty o zatrzymanie autozapisu i przeładowanie; `false` — brak `BroadcastChannel`. */
export function poprosInneKartyOUsuniecie(): boolean {
  if (typeof BroadcastChannel === 'undefined') return false;
  try {
    const kanal = new BroadcastChannel(NAZWA_KANALU);
    kanal.postMessage({ typ: TYP_USUNIECIA });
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
): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  try {
    const kanal = new BroadcastChannel(NAZWA_KANALU);
    kanal.onmessage = (e: MessageEvent) => {
      if ((e.data as { typ?: unknown } | null)?.typ !== TYP_USUNIECIA) return;
      zatrzymaj();
      przeladuj();
    };
    return () => kanal.close();
  } catch {
    return () => {};
  }
}
