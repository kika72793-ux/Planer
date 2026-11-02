/**
 * Znaczniki czasu wejścia w 3D (E9-12): `performance.mark('scena3d:…')`, odczytywane przez
 * `tests/e2e/wejscie3d.spec.ts` (oraz w panelu Performance przeglądarki). Czysty, bez Reacta i Three.js.
 * Każda nazwa ustawia się raz na sesję (kolejne wywołania są pomijane), więc koszt jest pomijalny.
 */
const ustawione = new Set<string>();

export function znacznik(nazwa: string): void {
  if (ustawione.has(nazwa) || typeof performance === 'undefined') return;
  ustawione.add(nazwa);
  performance.mark(`scena3d:${nazwa}`);
}
