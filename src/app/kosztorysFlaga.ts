import { funkcjaWlaczona, KOSZTORYS_WLACZONY } from './funkcje';

// Stała wdrożenia mieszka w `funkcje.ts` (E21-01b): leniwe okno funkcji importuje ją stamtąd, więc ten plik
// nie wydziela się w osobny kawałek startu (nazwa „koszt…” w starcie łamie budżet `scena3d.spec.ts`).
export { KOSZTORYS_WLACZONY };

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
