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

/** Dane ładowane leniwie (poradniki, słownik, cennik, katalog mebli) — kandydaci do docache. */
const DANE_LENIWE = /^assets\/(poradnik|slownik|cennik|katalog)[^/]*\.js$/i;

/**
 * Lista do pobrania „na zapas” (E20-03b, ADR-048): to, czego nie ma w precache — duże kawałki
 * dynamiczne (Scena3D, PDF) i dane leniwe. Bez `index`, precache, map źródeł, /api/* i obcych
 * originów (nazwy z paczki są ścieżkami względnymi). Kolejność deterministyczna (po adresie).
 * @param {{ nazwa: string, rozmiar: number, dynamiczny: boolean, bajty?: number }[]} pliki
 * @param {number} limitDynamicznych
 * @returns {{ adres: string, bajty: number }[]}
 */
export function listaDocache(pliki, limitDynamicznych = 300_000) {
  const precache = new Set(listaPrecache(pliki, limitDynamicznych));
  const wynik = new Map();
  for (const p of pliki) {
    const adres = '/' + p.nazwa;
    if (!ROZSZERZENIA.test(p.nazwa) || /^(assets\/)?index[-.]/.test(p.nazwa)) continue;
    if (/^[a-z][a-z0-9+.-]*:|^\/|^api\//i.test(p.nazwa)) continue;
    if (precache.has(adres)) continue;
    const duzy = p.dynamiczny && p.rozmiar > limitDynamicznych;
    if (duzy || DANE_LENIWE.test(p.nazwa)) wynik.set(adres, p.bajty ?? p.rozmiar);
  }
  return [...wynik.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([adres, bajty]) => ({ adres, bajty }));
}

/** Suma bajtów listy docache (do pokazania rozmiaru przed pobraniem i do paska postępu). */
export function sumaBajtow(lista) {
  return lista.reduce((s, p) => s + p.bajty, 0);
}

/** Docache po aktywacji nowej wersji tylko wtedy, gdy klient zapamiętał wybór (jawne `true`). */
export function doCachePoAktywacji(wybor) {
  return wybor === true;
}

/** Krótka, deterministyczna wersja z listy (nazwy w paczce zawierają skróty treści). */
export function wersjaPrecache(adresy) {
  let h = 2166136261;
  for (const znak of adresy.join('\n')) h = Math.imul(h ^ znak.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}

/**
 * Co zrobić z żądaniem: 'siec' (nie obsługujemy), 'powloka' (nawigacja do aplikacji `/` — powłoka
 * z cache, sieć gdy jej brak; E20-05, uzupełnienie ADR-035), 'nawigacja' (inne strony: sieć, a offline powłoka),
 * 'cache-pierwszy' (precache) albo 'runtime' (kawałki /assets/ — cache przy pierwszym użyciu).
 * /api/* (ULDK, doradca) zawsze z sieci.
 * @param {{ sciezka: string, wlasnyOrigin: boolean, metoda: string, nawigacja: boolean, precache: Set<string> }} z
 * @returns {'siec' | 'powloka' | 'nawigacja' | 'cache-pierwszy' | 'runtime'}
 */
export function decyzja(z) {
  if (z.metoda !== 'GET' || !z.wlasnyOrigin || z.sciezka.startsWith('/api/')) return 'siec';
  if (z.nawigacja)
    return z.sciezka === '/' || z.sciezka === '/index.html' ? 'powloka' : 'nawigacja';
  if (z.precache.has(z.sciezka)) return 'cache-pierwszy';
  if (z.sciezka.startsWith('/assets/')) return 'runtime';
  return 'siec';
}
