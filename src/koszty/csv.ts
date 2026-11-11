import type { Projekt } from '@/projekt/schemat';
import { wartoscRekordu } from '@/wspolne/rekord';
import type { Budzet } from './budzet';
import { DZIELNIK_JEDNOSTKI, naJednostkeGlowna, type JednostkaCennika } from './jednostki';
import type { Kosztorys, PozycjaKosztorysu } from './kosztorys';

/**
 * Eksport CSV (E17-05a, ADR-042): UTF-8 z BOM, separator `;`, CRLF po każdym wierszu (także
 * ostatnim), przecinek dziesiętny (Excel w polskich ustawieniach), cudzysłowy wg RFC 4180.
 * Komórki tekstowe zaczynające się od `=`, `+`, `-`, `@` (także w pełnej szerokości: `＝`, `＋`,
 * `－`, `＠` — arkusze potrafią je znormalizować), tabulatora lub CR dostają prefiks `'`
 * (ochrona przed wstrzyknięciem formuł); komórki liczbowe (`Liczba`) są budowane wyłącznie
 * z cyfr, więc ujemna kwota nie jest brana za formułę. Kwoty: „1234,56” (bez zł i separatorów
 * tysięcy), ilości w m/m²/m³ z 2 miejscami (w dół) i osobna kolumna w mm/mm²/mm³.
 */

export const BOM = '﻿';
const SEPARATOR = ';';
const KONIEC_WIERSZA = '\r\n';

/** Komórka liczbowa, już sformatowana (cyfry, ewentualnie minus i przecinek). */
export interface Liczba {
  liczba: string;
}
export type Komorka = string | Liczba;

export const liczba = (tekst: string): Liczba => ({ liczba: tekst });

const POCZATKI_FORMUL = /^[=+\-@\t\r\uff1d\uff0b\uff0d\uff20]/;

/** Tekst z ochroną przed formułami (prefiks apostrofu). */
export const zabezpieczKomorke = (tekst: string): string =>
  POCZATKI_FORMUL.test(tekst) ? `'${tekst}` : tekst;

function komorka(k: Komorka): string {
  const tekst = typeof k === 'string' ? zabezpieczKomorke(k) : k.liczba;
  return /[;"\r\n]/.test(tekst) ? `"${tekst.replaceAll('"', '""')}"` : tekst;
}

/** Wiersze → tekst CSV z BOM. */
export function zapiszCsv(wiersze: readonly (readonly Komorka[])[]): string {
  return BOM + wiersze.map((w) => w.map(komorka).join(SEPARATOR) + KONIEC_WIERSZA).join('');
}

/** Grosze → „1234,56” (ujemne z minusem). */
export function kwotaCsv(gr: number | bigint): string {
  const w = BigInt(gr);
  const abs = w < 0n ? -w : w;
  return `${w < 0n ? '-' : ''}${abs / 100n},${(abs % 100n).toString().padStart(2, '0')}`;
}

/** Punkty bazowe → „10,00” (procent z 2 miejscami). */
export const procentCsv = (bp: number): string =>
  `${Math.floor(bp / 100)},${String(bp % 100).padStart(2, '0')}`;

const JEDNOSTKI: Readonly<Record<JednostkaCennika, string>> = {
  m: 'm',
  m2: 'm²',
  m3: 'm³',
  szt: 'szt.',
  kpl: 'kpl.',
};

/** Ilość w jednostce cennika: m, m², m³ z 2 miejscami (w dół), sztuki bez miejsc. */
export function iloscCsv(ilosc: number, jednostka: JednostkaCennika): string {
  const dzielnik = DZIELNIK_JEDNOSTKI[jednostka];
  if (dzielnik === 1) return String(ilosc);
  const { calkowite, setne } = naJednostkeGlowna(ilosc, dzielnik);
  return `${calkowite},${String(setne).padStart(2, '0')}`;
}

const RODZAJE: Readonly<Record<PozycjaKosztorysu['rodzaj'], string>> = {
  material: 'materiał',
  robocizna: 'robocizna',
  komplet: 'komplet',
  wlasna: 'własna',
};

const POCHODZENIE = {
  uzytkownik: 'Twoja',
  'cennik-region': 'cennik (region)',
  'cennik-pl': 'cennik (cała Polska)',
} as const;

function zrodloCeny(p: PozycjaKosztorysu): string {
  const c = p.cena;
  if (c === null) return 'brak ceny';
  const poglad = c.rodzajZrodla === 'poglądowa' ? ', przykładowa — sprawdź' : '';
  return `${POCHODZENIE[c.pochodzenie]}${poglad}${c.zrodlo === null ? '' : `: ${c.zrodlo}`}`;
}

export interface OpcjeCsv {
  /** Nazwy etapów wg id (z `proces.json`); bez nich w kolumnie jest id etapu. */
  nazwyEtapow?: Readonly<Record<string, string>>;
}

const etap = (id: string, o: OpcjeCsv) => wartoscRekordu(o.nazwyEtapow, id) ?? id;

/** CSV kosztorysu: jeden wiersz na pozycję (bez wierszy sum — sumuje arkusz). */
export function kosztorysCsv(k: Kosztorys, opcje: OpcjeCsv = {}): string {
  const naglowek = [
    'Etap',
    'Element',
    'Pozycja',
    'Rodzaj',
    'Jednostka',
    'Ilość',
    'Ilość (mm/mm²/mm³/szt.)',
    'Cena jednostkowa (zł)',
    'Cena zawiera VAT',
    'Źródło ceny',
    'Data ceny',
    'Stawka VAT (%)',
    'Netto (zł)',
    'VAT (zł)',
    'Brutto (zł)',
    'Uwagi',
  ];
  const wiersze: Komorka[][] = k.pozycje.map((p) => [
    etap(p.etap, opcje),
    p.element ?? 'pozycja własna',
    p.nazwa,
    RODZAJE[p.rodzaj],
    JEDNOSTKI[p.jednostka],
    liczba(iloscCsv(p.ilosc, p.jednostka)),
    liczba(String(p.ilosc)),
    p.cena === null ? '' : liczba(kwotaCsv(p.cena.kwotaGr)),
    p.cena === null ? '' : p.cena.zawieraVat ? 'tak' : 'nie',
    zrodloCeny(p),
    p.cena?.data ?? '',
    p.stawka.bp === null ? 'brak' : liczba(procentCsv(p.stawka.bp)),
    liczba(kwotaCsv(p.nettoGr)),
    liczba(kwotaCsv(p.vatGr)),
    liczba(kwotaCsv(p.bruttoGr)),
    p.ostrzezenia.join(' | '),
  ]);
  return zapiszCsv([naglowek, ...wiersze]);
}

/** CSV wydatków (`costs.expenses`): jeden wiersz na wydatek lub zwrot, kwota zawsze dodatnia. */
export function wydatkiCsv(projekt: Pick<Projekt, 'costs'>, opcje: OpcjeCsv = {}): string {
  const naglowek = [
    'Data',
    'Etap',
    'Krok',
    'Rodzaj',
    'Opis',
    'Płatnik',
    'Dokument',
    'Numer dokumentu',
    'Kwota (zł)',
    'Kwota zawiera VAT',
    'Klucz stawki VAT',
    'Pozycja',
    'Liczba skanów',
  ];
  const DOKUMENTY = { invoice: 'faktura', receipt: 'paragon', other: 'inny' } as const;
  const wiersze: Komorka[][] = (projekt.costs?.expenses ?? []).map((w) => [
    w.date,
    etap(w.stageId, opcje),
    w.stepId ?? '',
    w.kind === 'refund' ? 'zwrot' : 'wydatek',
    w.description,
    w.payee ?? '',
    w.document ? DOKUMENTY[w.document.kind] : '',
    w.document?.number ?? '',
    liczba(kwotaCsv(w.amount)),
    w.includesVat ? 'tak' : 'nie',
    w.vatKey ?? '',
    w.itemId ?? '',
    liczba(String(w.photos.length)),
  ]);
  return zapiszCsv([naglowek, ...wiersze]);
}

/** CSV budżetu: plan, wydatki i odchylenie per etap (odchylenie w zł i w % planu). */
export function budzetCsv(b: Budzet, opcje: OpcjeCsv = {}): string {
  const naglowek = [
    'Etap',
    'Plan (zł)',
    'Źródło planu',
    'Wydatki (zł)',
    'Odchylenie (zł)',
    'Odchylenie (%)',
    'Etap zakończony',
  ];
  const wiersze: Komorka[][] = b.etapy.map((e) => [
    etap(e.etap, opcje),
    e.plan === null ? '' : liczba(kwotaCsv(e.plan.kwotaGr)),
    e.plan === null ? '' : e.plan.zrodlo === 'reczny' ? 'ręczny' : 'kosztorys',
    liczba(kwotaCsv(e.wydatkiGr)),
    e.odchylenieGr === null ? '' : liczba(kwotaCsv(e.odchylenieGr)),
    e.odchylenieBp === null
      ? ''
      : liczba(`${e.odchylenieBp < 0 ? '-' : ''}${procentCsv(Math.abs(e.odchylenieBp))}`),
    e.zakonczony === null ? 'nie wiadomo' : e.zakonczony ? 'tak' : 'nie',
  ]);
  return zapiszCsv([naglowek, ...wiersze]);
}
