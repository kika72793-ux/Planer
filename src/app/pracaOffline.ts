// E20-03c: wybór „Przygotuj do pracy bez sieci” — zapamiętany w localStorage (nie w projekcie) i
// odpowiedź na pytanie service workera po aktualizacji (`DOCACHE_ZAPYTAJ` → `DOCACHE_WYBOR`).
// Klucz zapisuje też `PracaOffline.tsx` (osobny kawałek — wspólny moduł doszedłby do listy zależności startu).
const KLUCZ = 'planer-docache-wybor';

export function odczytajWybor(): boolean {
  try {
    return localStorage.getItem(KLUCZ) === 'tak';
  } catch {
    return false;
  }
}

/** Nasłuch pytania service workera; zwraca funkcję odpinającą. Bez SW nic nie robi. */
export function odpowiadajNaZapytanieDocache(): () => void {
  if (!('serviceWorker' in navigator)) return () => undefined;
  const kontener = navigator.serviceWorker;
  const naWiadomosc = (e: MessageEvent) => {
    if (e.data?.typ !== 'DOCACHE_ZAPYTAJ') return;
    kontener.controller?.postMessage({ typ: 'DOCACHE_WYBOR', wybor: odczytajWybor() });
  };
  kontener.addEventListener('message', naWiadomosc);
  return () => kontener.removeEventListener('message', naWiadomosc);
}
