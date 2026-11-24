import { funkcjaWlaczona } from './funkcje';

/** Wyłącznik bez wdrożenia: `false` — brak wejścia „Poradniki” i odnośników „Poradnik” (ADR-044). */
export const PORADNIKI_WLACZONE = true;

/**
 * Czy poradniki są włączone. Tylko w trybie e2e (`--mode e2e`; w buildzie produkcyjnym gałąź jest
 * usuwana) test może je wyłączyć przez `window.__PLANER_PORADNIKI_WLACZONE__ = false`.
 */
export function poradnikiWlaczone(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_PORADNIKI_WLACZONE__?: unknown })
      .__PLANER_PORADNIKI_WLACZONE__;
    if (typeof podmiana === 'boolean') return podmiana && funkcjaWlaczona('poradniki');
  }
  return PORADNIKI_WLACZONE && funkcjaWlaczona('poradniki');
}
