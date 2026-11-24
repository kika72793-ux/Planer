import { porazka, sukces, type Wynik } from '../../src/wspolne/wynik.ts';
import { czytajOgraniczone } from '../_wspolne/odpowiedz.ts';
import type { BladUldk, ZapytanieUldk } from './walidacja.ts';

/** Stały host GUGiK — żaden fragment adresu nie pochodzi z wejścia (brak SSRF). */
export const ADRES_ULDK = 'https://uldk.gugik.gov.pl/';
export const CZAS_MAKS_MS = 8000;
/** Limit odpowiedzi ULDK (E23-07): działka to kilka kB WKT; więcej = błąd usługi. */
export const MAKS_ODPOWIEDZ_B = 256 * 1024;

export interface DzialkaUldk {
  teryt: string;
  geometriaWkt: string;
  srid: 2180;
  numer: string;
  obreb: string;
  gmina: string;
  powiat: string;
  wojewodztwo: string;
}

export type PobierzFn = (
  url: string,
  init: { signal: AbortSignal; redirect: 'error' },
) => Promise<Response>;

const POLA = 'geom_wkt,teryt,parcel,region,commune,county,voivodeship';

/** Buduje adres na stały host; parametry pochodzą wyłącznie ze zwalidowanego zapytania. */
export function zbudujAdres(z: ZapytanieUldk): string {
  const u = new URL(ADRES_ULDK);
  u.searchParams.set('result', POLA);
  u.searchParams.set('srid', '2180');
  if (z.rodzaj === 'id') {
    u.searchParams.set('request', 'GetParcelById');
    u.searchParams.set('id', z.id);
  } else if (z.rodzaj === 'nr') {
    u.searchParams.set('request', 'GetParcelByIdOrNr');
    u.searchParams.set('id', `${z.obreb}.${z.nr}`);
  } else {
    u.searchParams.set('request', 'GetParcelByXY');
    u.searchParams.set('xy', `${z.x},${z.y},2180`);
  }
  return u.toString();
}

const niedostepna = (): BladUldk => ({
  kod: 'usluga-niedostepna',
  komunikat: 'Usługa GUGiK jest niedostępna — narysuj granicę ręcznie',
});

// Tylko wielokąty i znaki WKT; opcjonalny prefiks „SRID=2180;”.
const WKT = /^(?:SRID=2180;)?((?:MULTI)?POLYGON\s*\(\([-0-9., ()]+\)\))$/;

/**
 * Odpowiedź ULDK: linia 1 = status („0” albo „-1 opis”), potem jedna linia danych
 * rozdzielona „|” w kolejności POLA.
 */
export function parsujOdpowiedz(tekst: string): Wynik<DzialkaUldk, BladUldk> {
  const linie = tekst.split(/\r?\n/).filter((l) => l.trim() !== '');
  const status = linie[0]?.trim() ?? '';
  if (status.startsWith('-1')) {
    return porazka({ kod: 'nie-znaleziono', komunikat: 'Nie znaleziono działki.' });
  }
  const pola = (linie[1] ?? '').split('|');
  const wkt = WKT.exec((pola[0] ?? '').trim());
  const teryt = (pola[1] ?? '').trim();
  if (status !== '0' || !wkt || teryt === '' || pola.length < 7) return porazka(niedostepna());
  return sukces({
    teryt,
    geometriaWkt: wkt[1] ?? '',
    srid: 2180,
    numer: (pola[2] ?? '').trim(),
    obreb: (pola[3] ?? '').trim(),
    gmina: (pola[4] ?? '').trim(),
    powiat: (pola[5] ?? '').trim(),
    wojewodztwo: (pola[6] ?? '').trim(),
  });
}

/** Pobiera działkę z GUGiK z limitem czasu; każda awaria → „usluga-niedostepna”. */
export async function pobierzDzialke(
  z: ZapytanieUldk,
  pobierz: PobierzFn,
  czasMs = CZAS_MAKS_MS,
): Promise<Wynik<DzialkaUldk, BladUldk>> {
  const ac = new AbortController();
  const stoper = setTimeout(() => ac.abort(), czasMs);
  try {
    const odp = await pobierz(zbudujAdres(z), { signal: ac.signal, redirect: 'error' });
    if (!odp.ok) return porazka(niedostepna());
    const tresc = await czytajOgraniczone(odp, MAKS_ODPOWIEDZ_B);
    if (tresc === undefined) return porazka(niedostepna());
    return parsujOdpowiedz(new TextDecoder().decode(tresc));
  } catch {
    return porazka(niedostepna());
  } finally {
    clearTimeout(stoper);
  }
}
