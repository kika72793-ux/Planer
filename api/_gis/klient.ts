import { porazka, sukces, type Wynik } from '../../src/wspolne/wynik.ts';
import type { BladGis, ZapytanieGis } from './walidacja.ts';

/** Stałe hosty GUGiK — żaden fragment hosta ani ścieżki nie pochodzi z wejścia (brak SSRF). */
export const ADRES_ORTO =
  'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution';
export const ADRES_NMT = 'https://services.gugik.gov.pl/nmt/';
export const HOSTY_DOZWOLONE: readonly string[] = [
  'mapy.geoportal.gov.pl',
  'services.gugik.gov.pl',
];

export const CZAS_MAKS_MS = 8000;
export const MAKS_KAFEL_B = 512 * 1024;
export const MAKS_NMT_B = 1024 * 1024;
export const MAKS_PARTIA = 500;
export const MAKS_ROWNOLEGLE = 3;
export const UKLAD_WYSOKOSCI = 'PL-EVRF2007-NH';

export interface PobierzInit {
  signal: AbortSignal;
  redirect: 'manual';
  headers: Record<string, string>;
}
export type PobierzFn = (url: string, init: PobierzInit) => Promise<Response>;

export interface SiatkaNmt {
  e0Mm: number;
  n0Mm: number;
  krokMm: number;
  kolumny: number;
  wiersze: number;
  h: (number | null)[];
  uklad: typeof UKLAD_WYSOKOSCI;
}

const niedostepna = (): BladGis => ({
  kod: 'usluga-niedostepna',
  komunikat: 'Usługa geoportalu jest niedostępna — spróbuj później.',
});

/** Adres kafla WMTS (KVP GetTile); tylko liczby z walidacji i stałe teksty. */
export function adresKafla(poziom: number, wiersz: number, kolumna: number): string {
  return (
    `${ADRES_ORTO}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTO&STYLE=default` +
    `&FORMAT=image/jpeg&TILEMATRIXSET=EPSG:2180&TILEMATRIX=EPSG:2180:${poziom}` +
    `&TILEROW=${wiersz}&TILECOL=${kolumna}`
  );
}

/** Punkt NMT w metrach EPSG:2180: `e` = wschód, `n` = północ. */
export interface PunktNmt {
  e: number;
  n: number;
}

/** Adres partii punktów NMT. Usługa: `x` = północ, `y` = wschód — pierwszy w parze jest północ. */
export function adresPartiiNmt(punkty: readonly PunktNmt[]): string {
  const lista = punkty.map((p) => `${p.n}+${p.e}`).join(',');
  return `${ADRES_NMT}?request=GetHByPointList&list=${lista}`;
}

/** Węzły siatki wierszami od południa, kolumnami od zachodu. */
export function wezlySiatki(z: Extract<ZapytanieGis, { usluga: 'nmt' }>): PunktNmt[] {
  const w: PunktNmt[] = [];
  for (let j = 0; j < z.wiersze; j++) {
    for (let i = 0; i < z.kolumny; i++) w.push({ e: z.e0 + i * z.krok, n: z.n0 + j * z.krok });
  }
  return w;
}

/**
 * Własna kopia reguły `mmZTekstu` z `src/gis/uklad.ts` (api/ nie importuje `src/gis`; test zgodności
 * na tych samych przypadkach): `[+-]cyfry[.cyfry]` → mm całkowite; > 3 miejsca → połówki od zera.
 * Niepoprawny tekst → `undefined`.
 */
export function mmZTekstu(tekst: string): number | undefined {
  const m = /^([+-]?)(\d{1,12})(?:\.(\d+))?$/.exec(tekst.trim());
  if (m === null) return undefined;
  const [, znak, calosci, ulamek = ''] = m;
  let mm = Number(calosci) * 1000 + Number((ulamek + '000').slice(0, 3));
  if (ulamek.length > 3 && ulamek.charCodeAt(3) >= 53) mm += 1;
  return znak === '-' ? -mm + 0 : mm;
}

const BRAK_DANYCH = new Set(['-9999', 'nodata', 'nan', 'null']);

/**
 * Odpowiedź GetHByPointList: wpisy rozdzielone przecinkiem lub końcem linii, każdy „x y h”
 * (x = północ, y = wschód, h w m). Liczba i kolejność wpisów musi odpowiadać zapytaniu
 * (współrzędne zgodne z zapytanymi z dokładnością 1 m) — zamiana osi lub inny format → błąd.
 */
export function parsujPartie(
  tekst: string,
  punkty: readonly PunktNmt[],
): Wynik<(number | null)[], BladGis> {
  const wpisy = tekst
    .split(/[,\r\n]+/)
    .map((w) => w.trim())
    .filter((w) => w !== '');
  if (wpisy.length !== punkty.length) return porazka(niedostepna());
  const h: (number | null)[] = [];
  for (const [i, wpis] of wpisy.entries()) {
    const c = wpis.split(/\s+/);
    const p = punkty[i];
    if (c.length !== 3 || p === undefined) return porazka(niedostepna());
    const n = mmZTekstu(c[0] ?? '');
    const e = mmZTekstu(c[1] ?? '');
    if (n === undefined || e === undefined) return porazka(niedostepna());
    if (Math.abs(n - p.n * 1000) > 1000 || Math.abs(e - p.e * 1000) > 1000) {
      return porazka(niedostepna());
    }
    const surowa = (c[2] ?? '').toLowerCase();
    if (BRAK_DANYCH.has(surowa)) {
      h.push(null);
      continue;
    }
    const mm = mmZTekstu(surowa);
    if (mm === undefined) return porazka(niedostepna());
    h.push(mm);
  }
  return sukces(h);
}

/** Czyta treść z limitem bajtów; ponad limit → `undefined` (strumień jest przerywany). */
async function czytajOgraniczone(odp: Response, maks: number): Promise<Uint8Array | undefined> {
  const deklarowana = Number(odp.headers.get('content-length'));
  if (Number.isFinite(deklarowana) && deklarowana > maks) return undefined;
  if (odp.body === null) return new Uint8Array(0);
  const czytnik = odp.body.getReader();
  const kawalki: Uint8Array[] = [];
  let suma = 0;
  for (;;) {
    const { done, value } = await czytnik.read();
    if (done) break;
    suma += value.byteLength;
    if (suma > maks) {
      await czytnik.cancel().catch(() => undefined);
      return undefined;
    }
    kawalki.push(value);
  }
  const wynik = new Uint8Array(suma);
  let przesuniecie = 0;
  for (const k of kawalki) {
    wynik.set(k, przesuniecie);
    przesuniecie += k.byteLength;
  }
  return wynik;
}

/** Jedno zapytanie do usługi: tylko host z białej listy, https, bez przekierowań, limit czasu i rozmiaru. */
async function pobierzTresc(
  url: string,
  pobierz: PobierzFn,
  akceptuj: (typ: string) => boolean,
  maks: number,
  czasMs: number,
): Promise<Wynik<Uint8Array, BladGis>> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return porazka(niedostepna());
  }
  if (u.protocol !== 'https:' || !HOSTY_DOZWOLONE.includes(u.hostname) || u.port !== '') {
    return porazka(niedostepna());
  }
  const ac = new AbortController();
  const stoper = setTimeout(() => ac.abort(), czasMs);
  try {
    // Nagłówki klienta nie są przekazywane (cookie, authorization) — tylko stałe.
    const odp = await pobierz(url, {
      signal: ac.signal,
      redirect: 'manual',
      headers: { Accept: '*/*' },
    });
    if (odp.status < 200 || odp.status > 299) return porazka(niedostepna());
    const typ = (odp.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (!akceptuj(typ)) return porazka(niedostepna());
    const tresc = await czytajOgraniczone(odp, maks);
    return tresc === undefined ? porazka(niedostepna()) : sukces(tresc);
  } catch {
    return porazka(niedostepna());
  } finally {
    clearTimeout(stoper);
  }
}

const JPEG = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Kafel ortofotomapy: JPEG bez zmian (sprawdzony typ i sygnatura). */
export async function pobierzKafel(
  poziom: number,
  wiersz: number,
  kolumna: number,
  pobierz: PobierzFn,
  czasMs = CZAS_MAKS_MS,
): Promise<Wynik<Uint8Array, BladGis>> {
  const w = await pobierzTresc(
    adresKafla(poziom, wiersz, kolumna),
    pobierz,
    (t) => t === 'image/jpeg',
    MAKS_KAFEL_B,
    czasMs,
  );
  if (!w.ok) return w;
  return JPEG(w.wartosc) ? w : porazka(niedostepna());
}

/** Siatka wysokości: partie ≤ 500 punktów, ≤ 3 równolegle; każda awaria → 503. */
export async function pobierzSiatke(
  z: Extract<ZapytanieGis, { usluga: 'nmt' }>,
  pobierz: PobierzFn,
  czasMs = CZAS_MAKS_MS,
): Promise<Wynik<SiatkaNmt, BladGis>> {
  const wezly = wezlySiatki(z);
  const partie: PunktNmt[][] = [];
  for (let i = 0; i < wezly.length; i += MAKS_PARTIA) partie.push(wezly.slice(i, i + MAKS_PARTIA));
  const wyniki: (Wynik<(number | null)[], BladGis> | undefined)[] = partie.map(() => undefined);
  let nastepna = 0;
  let przerwane = false;
  const robotnik = async (): Promise<void> => {
    while (!przerwane && nastepna < partie.length) {
      const i = nastepna++;
      const punkty = partie[i] ?? [];
      const odp = await pobierzTresc(
        adresPartiiNmt(punkty),
        pobierz,
        (t) => t.startsWith('text/'),
        MAKS_NMT_B,
        czasMs,
      );
      const w = odp.ok ? parsujPartie(new TextDecoder('utf-8').decode(odp.wartosc), punkty) : odp;
      wyniki[i] = w;
      if (!w.ok) przerwane = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAKS_ROWNOLEGLE, partie.length) }, robotnik));
  const h: (number | null)[] = [];
  for (const w of wyniki) {
    if (w === undefined) continue;
    if (!w.ok) return w;
    h.push(...w.wartosc);
  }
  return sukces({
    e0Mm: z.e0 * 1000,
    n0Mm: z.n0 * 1000,
    krokMm: z.krok * 1000,
    kolumny: z.kolumny,
    wiersze: z.wiersze,
    h,
    uklad: UKLAD_WYSOKOSCI,
  });
}
