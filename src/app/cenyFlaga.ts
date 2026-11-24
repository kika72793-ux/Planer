import { funkcjaWlaczona } from './funkcje';

/** Wyłącznik bez wdrożenia: `false` — brak sekcji „Ceny i sklepy” (baza cen z pliku v17 nadal się wczytuje). */
export const CENY_WLACZONE = true;

/**
 * Czy sekcja „Ceny i sklepy” jest włączona. Tylko w trybie e2e (`--mode e2e`; w buildzie produkcyjnym
 * gałąź jest usuwana) test może ją wyłączyć przez `window.__PLANER_CENY_WLACZONE__ = false`.
 */
export function cenyWlaczone(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_CENY_WLACZONE__?: unknown })
      .__PLANER_CENY_WLACZONE__;
    if (typeof podmiana === 'boolean')
      return podmiana && funkcjaWlaczona('ceny') && funkcjaWlaczona('kosztorys');
  }
  return CENY_WLACZONE && funkcjaWlaczona('ceny') && funkcjaWlaczona('kosztorys');
}
