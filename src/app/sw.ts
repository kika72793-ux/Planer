import { useSyncExternalStore } from 'react';

// Rejestracja service workera (E5-03, ADR-035). Tylko w buildzie produkcyjnym; w trybie `e2e`
// tylko gdy test ustawi localStorage `planer-sw=1`, żeby inne testy nie miały cache.
let czekajacy: ServiceWorker | null = null;
const sluchacze = new Set<() => void>();
const powiadom = () => sluchacze.forEach((f) => f());

export function zarejestrujSw(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  if (import.meta.env.MODE === 'e2e' && localStorage.getItem('planer-sw') !== '1') return;
  // Nowa wersja przejęła stronę (także z innej karty) — baner nieaktualny.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    czekajacy = null;
    powiadom();
  });
  void navigator.serviceWorker.register('/sw.js').then((r) => {
    const sprawdz = (sw: ServiceWorker | null) => {
      if (sw && navigator.serviceWorker.controller) {
        czekajacy = sw;
        powiadom();
      }
    };
    sprawdz(r.waiting);
    r.addEventListener('updatefound', () => {
      const nowy = r.installing;
      nowy?.addEventListener('statechange', () => nowy.state === 'installed' && sprawdz(nowy));
    });
  });
}

/** Wczytuje nową wersję: aktywuje czekający SW i przeładowuje stronę po przejęciu. */
export function odswiezNaNowaWersje(): void {
  // Już aktywowany w innej karcie — controllerchange tu minął; od razu przeładuj.
  if (
    !czekajacy ||
    czekajacy.state === 'activated' ||
    navigator.serviceWorker.controller === czekajacy
  ) {
    location.reload();
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
    once: true,
  });
  czekajacy.postMessage('SKIP_WAITING');
}

export function useNowaWersja(): boolean {
  return useSyncExternalStore(
    (cb) => (sluchacze.add(cb), () => void sluchacze.delete(cb)),
    () => czekajacy !== null,
    () => false,
  );
}
