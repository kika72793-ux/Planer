import { funkcjaWlaczona } from './funkcje';

/** Wyłącznik bez wdrożenia: `false` — brak panelu planu budowy i suwaka (plik ze stanem budowy nadal się wczytuje). */
export const BUDOWA_WLACZONA = true;

/**
 * Czy plan budowy jest włączony. Tylko w trybie e2e (`--mode e2e`; w buildzie produkcyjnym gałąź jest
 * usuwana) test może wyłączyć funkcję przez `window.__PLANER_BUDOWA_WLACZONA__ = false`.
 */
export function budowaWlaczona(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_BUDOWA_WLACZONA__?: unknown })
      .__PLANER_BUDOWA_WLACZONA__;
    if (typeof podmiana === 'boolean') return podmiana && funkcjaWlaczona('plan-budowy');
  }
  return BUDOWA_WLACZONA && funkcjaWlaczona('plan-budowy');
}

/** Panel „Plan budowy” (z zakładkami) albo sam panel list: widoczny, gdy włączony jest plan budowy lub listy. */
export const budowaLubListy = (): boolean => budowaWlaczona() || funkcjaWlaczona('listy');
