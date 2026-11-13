/** Wyłącznik bez wdrożenia: `false` — brak wejścia „Asystent — krok po kroku” (dane projektu nie zależą od flagi). */
export const ASYSTENT_WLACZONY = true;

/**
 * Czy asystent jest włączony. Tylko w trybie e2e (`--mode e2e`; w buildzie produkcyjnym gałąź jest
 * usuwana) test może go wyłączyć przez `window.__PLANER_ASYSTENT_WLACZONY__ = false`.
 */
export function asystentWlaczony(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_ASYSTENT_WLACZONY__?: unknown })
      .__PLANER_ASYSTENT_WLACZONY__;
    if (typeof podmiana === 'boolean') return podmiana;
  }
  return ASYSTENT_WLACZONY;
}
