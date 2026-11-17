/** Wyłącznik bez wdrożenia: `false` — brak funkcji telefonu z etapu 20 (instalacja, skróty z adresu). */
export const MOBILNE_WLACZONE = true;

/**
 * Czy funkcje mobilne (E20) są włączone. Tylko w trybie e2e (`--mode e2e`; w buildzie produkcyjnym
 * gałąź jest usuwana) test może je wyłączyć przez `window.__PLANER_MOBILNE_WLACZONE__ = false`.
 */
export function mobilneWlaczone(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_MOBILNE_WLACZONE__?: unknown })
      .__PLANER_MOBILNE_WLACZONE__;
    if (typeof podmiana === 'boolean') return podmiana;
  }
  return MOBILNE_WLACZONE;
}
