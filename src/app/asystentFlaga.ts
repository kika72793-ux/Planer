import { funkcjaWlaczona } from './funkcje';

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
    if (typeof podmiana === 'boolean') return podmiana && funkcjaWlaczona('asystent');
  }
  return ASYSTENT_WLACZONY && funkcjaWlaczona('asystent');
}

/** Wyłącznik bez wdrożenia: `false` — brak przycisków „Pomoc” w panelach (ADR-046, E12-03c). */
export const POMOC_WLACZONA = true;

/**
 * Czy pomoc paneli jest włączona. Tylko w trybie e2e test może ją wyłączyć przez
 * `window.__PLANER_POMOC_WLACZONA__ = false` (w buildzie produkcyjnym gałąź jest usuwana).
 */
export function pomocWlaczona(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_POMOC_WLACZONA__?: unknown })
      .__PLANER_POMOC_WLACZONA__;
    if (typeof podmiana === 'boolean') return podmiana && funkcjaWlaczona('podpowiedzi');
  }
  return POMOC_WLACZONA && funkcjaWlaczona('podpowiedzi');
}
