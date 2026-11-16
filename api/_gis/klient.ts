import { porazka, sukces, type Wynik } from '../../src/wspolne/wynik.ts';
import { MAKS_ODPOWIEDZ_INFO_B, type PlanMpzp, parsujInfo } from './mpzp.ts';
import type { BladGis, ZapytanieGis } from './walidacja.ts';

/** Stałe hosty GUGiK — żaden fragment hosta ani ścieżki nie pochodzi z wejścia (brak SSRF). */
export const ADRES_ORTO =
  'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution';
export const ADRES_NMT = 'https://services.gugik.gov.pl/nmt/';
export const HOSTY_DOZWOLONE: readonly string[] = [
  'mapy.geoportal.gov.pl',
  'services.gugik.gov.pl',
];
/**
 * Usługa integrująca KIMPZP (E11-08: `integracja.gugik.gov.pl/cgi-bin/…` odsyła 302 na tę ścieżkę).
 * Dla większości gmin GetMap kończy się przekierowaniem 302 na serwer gminy (host spoza białej listy).
 */
export const ADRES_MPZP =
  'https://mapy.geoportal.gov.pl/wss/ext/KrajowaIntegracjaMiejscowychPlanowZagospodarowaniaPrzestrzennego';
/** Warstwa rysowana na mapie (capabilities: `queryable="0"`, więc nie nadaje się do GetFeatureInfo). */
export const WARSTWA_MPZP = 'wektor-pow';
/** Warstwa pytana o punkt (capabilities: `queryable="1"`; E11-08: zwraca dane planu gminy). */
export const WARSTWA_MPZP_INFO = 'wektor-str';

export const CZAS_MAKS_MS = 8000;
export const MAKS_KAFEL_B = 512 * 1024;
export const MAKS_NMT_B = 1024 * 1024;
export const MAKS_MAPA_B = 2 * 1024 * 1024;
/** Wspólny termin całej siatki NMT (limit funkcji ~10 s). */
export const TERMIN_SIATKI_MS = 9000;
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
    `${ADRES_ORTO}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTOFOTOMAPA&STYLE=default` +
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
    // E11-08: usługa daje „0” / „0.0” poza zasięgiem NMT (morze, zagranica) — dosłowne zero = brak danych.
    if (BRAK_DANYCH.has(surowa) || /^[+-]?0+(?:\.0+)?$/.test(surowa)) {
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
  termin?: AbortSignal,
  blad3xx: BladGis = niedostepna(),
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
      signal: termin ? AbortSignal.any([ac.signal, termin]) : ac.signal,
      redirect: 'manual',
      headers: { Accept: '*/*' },
    });
    if (odp.status >= 300 && odp.status < 400) return porazka(blad3xx);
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
  terminMs = TERMIN_SIATKI_MS,
): Promise<Wynik<SiatkaNmt, BladGis>> {
  const wspolny = new AbortController();
  let przekroczony = false;
  const stoperSiatki = setTimeout(() => {
    przekroczony = true;
    wspolny.abort();
  }, terminMs);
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
        wspolny.signal,
      );
      const w = odp.ok ? parsujPartie(new TextDecoder('utf-8').decode(odp.wartosc), punkty) : odp;
      wyniki[i] = w;
      if (!w.ok) przerwane = true;
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(MAKS_ROWNOLEGLE, partie.length) }, robotnik));
  } finally {
    clearTimeout(stoperSiatki);
  }
  if (przekroczony) {
    return porazka({
      kod: 'usluga-niedostepna',
      komunikat: 'Pobieranie terenu trwało za długo — spróbuj ponownie lub zmniejsz obszar.',
    });
  }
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

/** Mm → metry tekstem bez zbędnych zer: 500000500 → „500000.5”. */
export function mmNaM(mm: number): string {
  const c = Math.trunc(mm / 1000);
  const r = String(mm - c * 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return r === '' ? String(c) : `${c}.${r}`;
}

type MapaMpzp = Extract<ZapytanieGis, { usluga: 'mpzp-mapa' }>;
type InfoMpzp = Extract<ZapytanieGis, { usluga: 'mpzp-info' }>;

/** Wymiary obrazu: dłuższy bok = `px`, krótszy proporcjonalnie (≥ 1). */
export function wymiaryMapy(z: MapaMpzp): { szer: number; wys: number } {
  const dE = z.e1Mm - z.e0Mm;
  const dN = z.n1Mm - z.n0Mm;
  return dE >= dN
    ? { szer: z.px, wys: Math.max(1, Math.round((z.px * dN) / dE)) }
    : { szer: Math.max(1, Math.round((z.px * dE) / dN)), wys: z.px };
}

const WMS = (warstwy: string) => `SERVICE=WMS&VERSION=1.3.0&LAYERS=${warstwy}&CRS=EPSG:2180`;

/** `BBOX` w WMS 1.3.0 dla EPSG:2180: **północ, wschód**, północ, wschód (min, potem max). */
export function adresMapyMpzp(z: MapaMpzp): string {
  const { szer, wys } = wymiaryMapy(z);
  return (
    `${ADRES_MPZP}?${WMS(WARSTWA_MPZP)}&REQUEST=GetMap&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE` +
    `&BBOX=${mmNaM(z.n0Mm)},${mmNaM(z.e0Mm)},${mmNaM(z.n1Mm)},${mmNaM(z.e1Mm)}` +
    `&WIDTH=${szer}&HEIGHT=${wys}`
  );
}

/** Promień okna zapytania o punkt: 5 m (101 × 101 px, punkt w pikselu 50, 50). */
export const POL_OKNA_INFO_MM = 5000;

export function adresInfoMpzp(z: InfoMpzp): string {
  const r = POL_OKNA_INFO_MM;
  return (
    `${ADRES_MPZP}?${WMS(WARSTWA_MPZP_INFO)}&REQUEST=GetFeatureInfo&QUERY_LAYERS=${WARSTWA_MPZP_INFO}&STYLES=` +
    `&INFO_FORMAT=text/html&FEATURE_COUNT=10` +
    `&BBOX=${mmNaM(z.nMm - r)},${mmNaM(z.eMm - r)},${mmNaM(z.nMm + r)},${mmNaM(z.eMm + r)}` +
    `&WIDTH=101&HEIGHT=101&I=50&J=50`
  );
}

const PNG = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** E11-08: usługa odsyła 302 na serwer gminy (inny host) — nie podążamy za przekierowaniem. */
export const BLAD_GMINA_WLASNY_SERWER: BladGis = {
  kod: 'usluga-niedostepna',
  komunikat:
    'Plan dla tej gminy jest udostępniany tylko przez serwer gminy — sprawdź go w urzędzie gminy.',
};

export async function pobierzMapeMpzp(
  z: MapaMpzp,
  pobierz: PobierzFn,
  czasMs = CZAS_MAKS_MS,
): Promise<Wynik<Uint8Array, BladGis>> {
  const w = await pobierzTresc(
    adresMapyMpzp(z),
    pobierz,
    (t) => t === 'image/png',
    MAKS_MAPA_B,
    czasMs,
    undefined,
    BLAD_GMINA_WLASNY_SERWER,
  );
  if (!w.ok) return w;
  return PNG(w.wartosc) ? w : porazka(niedostepna());
}

const TYPY_INFO = new Set(['text/html', 'text/plain', 'text/xml', 'application/xml']);

export async function pobierzInfoMpzp(
  z: InfoMpzp,
  pobierz: PobierzFn,
  czasMs = CZAS_MAKS_MS,
): Promise<Wynik<PlanMpzp[], BladGis>> {
  let typ = '';
  const w = await pobierzTresc(
    adresInfoMpzp(z),
    pobierz,
    (t) => {
      typ = t;
      return TYPY_INFO.has(t);
    },
    MAKS_ODPOWIEDZ_INFO_B,
    czasMs,
    undefined,
    BLAD_GMINA_WLASNY_SERWER,
  );
  if (!w.ok) return w;
  const tekst = new TextDecoder('utf-8').decode(w.wartosc);
  // E11-08: usługa często oznacza XML gminy jako `text/html` — rozpoznajemy po początku treści.
  const xml =
    typ === 'application/xml' ||
    /^\s*(?:<hr\s*\/?>\s*)?<(?:\?xml|[\w.-]*GetFeatureInfo)/i.test(tekst);
  return sukces(parsujInfo(tekst, xml ? 'text/xml' : typ));
}
