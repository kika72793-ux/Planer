import { funkcjaWlaczona } from './funkcje';

/** Wyłącznik bez wdrożenia: `false` — brak wejścia „Gotowe układy” (dane projektu nie zależą od flagi). */
export const GOTOWCE_WLACZONE = true;

/**
 * Czy gotowe układy są włączone. Tylko w trybie e2e (`--mode e2e`; w buildzie produkcyjnym gałąź jest
 * usuwana) test może je wyłączyć przez `window.__PLANER_GOTOWCE_WLACZONE__ = false`.
 */
export function gotowceWlaczone(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_GOTOWCE_WLACZONE__?: unknown })
      .__PLANER_GOTOWCE_WLACZONE__;
    if (typeof podmiana === 'boolean') return podmiana && funkcjaWlaczona('gotowce');
  }
  return GOTOWCE_WLACZONE && funkcjaWlaczona('gotowce');
}
