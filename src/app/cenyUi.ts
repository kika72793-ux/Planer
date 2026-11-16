import type { BladOperacji } from '@/projekt/operacje';
import {
  MAKS_NOTOWAN,
  MAKS_SKLEPOW,
  type JednostkaZakupu,
  type Notowanie,
  type Projekt,
} from '@/projekt/schemat';
import { opisBleduKosztorysu } from './kosztorysUi';

/**
 * Logika sekcji „Ceny i sklepy” (E18-01e, ADR-047) bez Reacta: nazwy po polsku, losowe id,
 * komunikat limitów i geometria wykresu historii. Tylko w leniwych kawałkach (poza JS startowym).
 */

type Sklep = NonNullable<NonNullable<Projekt['costs']>['shops']>[number];

export const NAZWA_RODZAJU_SKLEPU: Readonly<Record<Sklep['kind'], string>> = {
  store: 'sklep stacjonarny',
  wholesale: 'hurtownia',
  online: 'sklep internetowy',
  other: 'inne',
};

export const NAZWA_ZRODLA_CENY: Readonly<Record<Notowanie['source']['kind'], string>> = {
  receipt: 'paragon',
  shelf: 'cena z półki',
  website: 'strona sklepu',
  offer: 'oferta',
  phone: 'telefon',
  other: 'inne',
};

export const NAZWA_JEDNOSTKI_ZAKUPU: Readonly<Record<JednostkaZakupu, string>> = {
  szt: 'szt.',
  opak: 'opak.',
  kg: 'kg',
  t: 't',
  m: 'm',
  m2: 'm²',
  m3: 'm³',
  l: 'l',
  kpl: 'kpl.',
};

const ZNAKI = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Losowe id `<prefiks>-<8 znaków>`; sklepy i notowania mają wspólną przestrzeń id. */
export function noweIdCen(prefiks: 'sklep' | 'notowanie', zajete: ReadonlySet<string>): string {
  for (;;) {
    const b = new Uint8Array(8);
    globalThis.crypto.getRandomValues(b);
    const id = `${prefiks}-${Array.from(b, (x) => ZNAKI[x % ZNAKI.length]).join('')}`;
    if (!zajete.has(id)) return id;
  }
}

/** Opis odrzuconej operacji bazy cen; limity — „Najwyżej 2000 notowań…” zamiast komunikatu schematu. */
export function opisBleduCen(b: BladOperacji): string {
  if (b.kod === 'niepoprawny-wynik') {
    const tekst = b.komunikaty.join(' ');
    if (tekst.includes('costs.quotes')) {
      return `Najwyżej ${MAKS_NOTOWAN} notowań — usuń niepotrzebne, żeby dodać nowe.`;
    }
    if (tekst.includes('costs.shops')) {
      return `Najwyżej ${MAKS_SKLEPOW} sklepów — usuń niepotrzebny sklep, żeby dodać nowy.`;
    }
  }
  return opisBleduKosztorysu(b);
}

/** Liczba notowań sklepu i celu (bez importu logiki bazy cen — dla etykiet w wierszach). */
export const liczbaNotowanCelu = (
  costs: Pick<NonNullable<Projekt['costs']>, 'quotes'>,
  kind: Notowanie['target']['kind'],
  id: string,
): number =>
  (costs.quotes ?? []).filter((n) => n.target.kind === kind && n.target.id === id).length;

/** Wiek notowania: „dziś”, „1 dzień”, „n dni temu”. */
export function opisWieku(dni: number): string {
  if (dni <= 0) return 'dziś';
  if (dni === 1) return 'wczoraj';
  return `${dni} dni temu`;
}

export const WYSOKOSC_WYKRESU = 120;
export const MARGINES_WYKRESU = 14;

export interface PunktWykresu {
  id: string;
  sklepId: string;
  data: string;
  gr: number;
  x: number;
  /** Współrzędna środka punktu; wysokość nad osią = `gr / maksGr × WYSOKOSC_WYKRESU`. */
  y: number;
}

/**
 * Punkty wykresu historii: od najstarszego do najnowszego (równe odstępy), wysokość proporcjonalna do
 * kwoty od zera (`maksGr` = największa kwota). `historia` jak z `historiaCen` (malejąco po dacie).
 */
export function punktyWykresu(
  historia: readonly Notowanie[],
  krok: number,
): { punkty: PunktWykresu[]; maksGr: number } {
  const rosnaco = [...historia].reverse();
  const maksGr = rosnaco.reduce((m, n) => Math.max(m, n.amount), 1);
  const dolna = MARGINES_WYKRESU + WYSOKOSC_WYKRESU;
  return {
    maksGr,
    punkty: rosnaco.map((n, i) => ({
      id: n.id,
      sklepId: n.shopId,
      data: n.date,
      gr: n.amount,
      x: 16 + i * krok,
      y: dolna - (n.amount / maksGr) * WYSOKOSC_WYKRESU,
    })),
  };
}

/** Listy wyboru z nazw (kolejność jak wyżej) — bez importu stałych schematu do leniwych kawałków. */
export const LISTA_RODZAJOW_SKLEPU = Object.keys(NAZWA_RODZAJU_SKLEPU) as Sklep['kind'][];
export const LISTA_ZRODEL_CENY = Object.keys(NAZWA_ZRODLA_CENY) as Notowanie['source']['kind'][];
export const LISTA_JEDNOSTEK_ZAKUPU = Object.keys(NAZWA_JEDNOSTKI_ZAKUPU) as JednostkaZakupu[];

export type RodzajPlikuZakupow = 'zakupy' | 'porownanie' | 'notowania' | 'ceny';

/**
 * Nazwa pliku eksportu cen (E18-02f): `zakupy-<projekt>-<RRRR-MM-DD>` z przyrostkiem
 * (`-porownanie.csv`, `-notowania.csv`) albo `.ceny.json` dla bazy cen. `<projekt>` to numer działki.
 */
export function nazwaPlikuZakupow(
  rodzaj: RodzajPlikuZakupow,
  nazwaProjektu: string | null | undefined,
  data: string,
): string {
  const nazwa = (nazwaProjektu ?? 'projekt').replace(/[^\w.-]+/g, '_');
  const baza = `zakupy-${nazwa}-${data}`;
  return rodzaj === 'ceny'
    ? `${baza}.ceny.json`
    : `${baza}${rodzaj === 'zakupy' ? '' : `-${rodzaj}`}.csv`;
}

/** Zapis tekstu jako pobrany plik (adres tymczasowy zwalniany po chwili). */
export function pobierzPlik(tresc: BlobPart, typ: string, nazwa: string): void {
  const url = URL.createObjectURL(new Blob([tresc], { type: typ }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nazwa;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
