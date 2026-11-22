import { funkcjaWlaczona } from './funkcje';

/** Wyłącznik bez wdrożenia: `false` — brak panelu „Kosztorys” (stan kosztorysu w pliku projektu nadal się wczytuje). */
export const KOSZTORYS_WLACZONY = true;

/**
 * Czy kosztorys jest włączony. Tylko w trybie e2e (`--mode e2e`; w buildzie produkcyjnym gałąź jest
 * usuwana) test może go wyłączyć przez `window.__PLANER_KOSZTORYS_WLACZONY__ = false`.
 */
export function kosztorysWlaczony(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_KOSZTORYS_WLACZONY__?: unknown })
      .__PLANER_KOSZTORYS_WLACZONY__;
    if (typeof podmiana === 'boolean') return podmiana && funkcjaWlaczona('kosztorys');
  }
  return KOSZTORYS_WLACZONY && funkcjaWlaczona('kosztorys');
}
