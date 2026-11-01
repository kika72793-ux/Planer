// Czysta logika service workera (E5-03, ADR-035). Wstrzykiwana do sw.js przy buildzie
// (wtyczka w vite.config.ts) i testowana jednostkowo.

/** Powłoka i pliki z public/, których nie ma w paczce w chwili generowania SW. */
export const PLIKI_PUBLICZNE = [
  '/index.html',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/ikona-192.png',
  '/ikona-512.png',
  '/ikona-maskowalna-512.png',
];

const ROZSZERZENIA = /\.(js|css|woff2?|svg|png|html)$/;

/**
 * Lista adresów do precache. Pomija mapy źródeł oraz duże kawałki ładowane na żądanie
 * (Scena3D, PDF) — te trafiają do cache dopiero przy pierwszym użyciu (decyzja „runtime”).
 * @param {{ nazwa: string, rozmiar: number, dynamiczny: boolean }[]} pliki
 * @param {number} limitDynamicznych
 * @returns {string[]}
 */
export function listaPrecache(pliki, limitDynamicznych = 300_000) {
  const adresy = pliki
    .filter((p) => ROZSZERZENIA.test(p.nazwa) && !(p.dynamiczny && p.rozmiar > limitDynamicznych))
    .map((p) => '/' + p.nazwa);
  return [...new Set([...adresy, ...PLIKI_PUBLICZNE])].sort();
}

/** Krótka, deterministyczna wersja z listy (nazwy w paczce zawierają skróty treści). */
export function wersjaPrecache(adresy) {
  let h = 2166136261;
  for (const znak of adresy.join('\n')) h = Math.imul(h ^ znak.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}

/**
 * Co zrobić z żądaniem: 'siec' (nie obsługujemy), 'nawigacja' (sieć, a offline powłoka),
 * 'cache-pierwszy' (precache) albo 'runtime' (kawałki /assets/ — cache przy pierwszym użyciu).
 * /api/* (ULDK, doradca) zawsze z sieci.
 * @param {{ sciezka: string, wlasnyOrigin: boolean, metoda: string, nawigacja: boolean, precache: Set<string> }} z
 * @returns {'siec' | 'nawigacja' | 'cache-pierwszy' | 'runtime'}
 */
export function decyzja(z) {
  if (z.metoda !== 'GET' || !z.wlasnyOrigin || z.sciezka.startsWith('/api/')) return 'siec';
  if (z.nawigacja) return 'nawigacja';
  if (z.precache.has(z.sciezka)) return 'cache-pierwszy';
  if (z.sciezka.startsWith('/assets/')) return 'runtime';
  return 'siec';
}
