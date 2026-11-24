import { funkcjaWlaczona } from './funkcje';

/**
 * Wyłącznik bez wdrożenia (ADR-045): `false` — brak sekcji „Zdjęcie i teren z geoportalu”.
 * W produkcji wyłączony do zielonego E11-08 i hostingu z `api/` (Vercel albo Netlify Functions).
 */
export const GEOPORTAL_WLACZONY = false;

/**
 * Czy geoportal jest włączony: w dev i w trybie e2e (`--mode e2e`) domyślnie tak; test może go
 * wyłączyć albo włączyć przez `window.__PLANER_GEOPORTAL_WLACZONY__` (tylko e2e — w buildzie
 * produkcyjnym ta gałąź jest usuwana). Parametr adresu `?geoportal=1` włącza go jawnie (próby
 * właściciela na wdrożeniu), `?geoportal=0` wyłącza.
 */
export function geoportalWlaczony(): boolean {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_GEOPORTAL_WLACZONY__?: unknown })
      .__PLANER_GEOPORTAL_WLACZONY__;
    if (typeof podmiana === 'boolean') return podmiana && funkcjaWlaczona('geoportal');
  }
  const parametr = new URLSearchParams(window.location.search).get('geoportal');
  if (parametr === '0') return false;
  return (
    (parametr === '1' ||
      import.meta.env.DEV ||
      import.meta.env.MODE === 'e2e' ||
      GEOPORTAL_WLACZONY) &&
    funkcjaWlaczona('geoportal')
  );
}
