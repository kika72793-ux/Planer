import type { Projekt } from '@/projekt/schemat';
import { wartoscRekordu } from '@/wspolne/rekord';
import { ETYKIETY_ZRODLA, opisCelu, type KontekstCelow } from './bazaCen';
import type { Budzet } from './budzet';
import { DZIELNIK_JEDNOSTKI, naJednostkeGlowna, type JednostkaCennika } from './jednostki';
import type { Kosztorys, PozycjaKosztorysu } from './kosztorys';
import type { JednostkaZakupu } from './materialy';
import type { PozycjaZakupu, WierszPorownania, WynikKoszykow } from './zakupy';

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

// --- E18-02d: lista zakupów, porównanie cen i historia notowań (ADR-047) ---

type Costs = Pick<Projekt, 'costs'>;

const JEDNOSTKI_ZAKUPU: Readonly<Record<JednostkaZakupu, string>> = {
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

/** Nazwa sklepu wg id (nieznany sklep — samo id). */
function nazwaSklepu(projekt: Costs, id: string): string {
  return projekt.costs?.shops?.find((s) => s.id === id)?.name ?? id;
}

/**
 * CSV listy zakupów: jeden wiersz na materiał i koszyk, w którym jest (w trybie `jeden-sklep`
 * materiał może wystąpić w kilku koszykach). Materiał poza koszykami (kupiony, bez ceny, bez
 * ilości, bez sklepu) ma wiersz bez ceny i wartości; sklep to wtedy ręczny wybór (albo pusty).
 * Na końcu wiersze „Dostawa” (koszt dostawy koszyka, gdy > 0), więc w trybach `najtaniej`
 * i `reczny` suma kolumny „Wartość” = suma „do kupienia” (pozycje + dostawy).
 */
export function zakupyCsv(
  lista: readonly PozycjaZakupu[],
  wynik: Pick<WynikKoszykow, 'koszyki'>,
  projekt: Costs,
): string {
  const naglowek = [
    'Materiał',
    'Ilość',
    'Jednostka',
    'Sklep',
    'Cena brutto (zł)',
    'Wartość (zł)',
    'Kupione',
  ];
  const wiersze: Komorka[][] = [];
  for (const p of lista) {
    const ilosc = p.ilosc === null ? '' : liczba(String(p.ilosc));
    const jednostka = JEDNOSTKI_ZAKUPU[p.jednostka];
    const kupione = p.kupione ? 'tak' : 'nie';
    const wKoszykach = wynik.koszyki.flatMap((k) =>
      k.pozycje.filter((x) => x.materialId === p.materialId).map((x) => ({ k, x })),
    );
    if (wKoszykach.length === 0) {
      const sklep = p.sklepId === null ? '' : nazwaSklepu(projekt, p.sklepId);
      wiersze.push([p.nazwa, ilosc, jednostka, sklep, '', '', kupione]);
      continue;
    }
    for (const { k, x } of wKoszykach) {
      wiersze.push([
        p.nazwa,
        ilosc,
        jednostka,
        nazwaSklepu(projekt, k.sklepId),
        liczba(kwotaCsv(x.cenaGr)),
        liczba(kwotaCsv(x.wartoscGr)),
        kupione,
      ]);
    }
  }
  for (const k of wynik.koszyki) {
    if (k.dostawaGr === null || k.dostawaGr === 0) continue;
    wiersze.push([
      'Dostawa',
      '',
      '',
      nazwaSklepu(projekt, k.sklepId),
      '',
      liczba(kwotaCsv(k.dostawaGr)),
      '',
    ]);
  }
  return zapiszCsv([naglowek, ...wiersze]);
}

const UWAGI_CENY = {
  'netto-bez-stawki': 'netto bez znanej stawki VAT',
  'inna-jednostka': 'inna jednostka niż zakup',
} as const;

/**
 * CSV porównania: materiał × sklepy projektu (kolejność `costs.shops`). Dla każdego sklepu dwie
 * kolumny: cena brutto za jednostkę zakupu i uwaga („nieaktualna”, powód braku porównania);
 * potem najtańszy sklep i różnica do najdroższej ceny (zł za jednostkę).
 */
export function porownanieCsv(wiersze: readonly WierszPorownania[], projekt: Costs): string {
  const sklepy = projekt.costs?.shops ?? [];
  const naglowek: Komorka[] = ['Materiał', 'Ilość', 'Jednostka'];
  for (const s of sklepy) naglowek.push(`${s.name} — cena brutto (zł)`, `${s.name} — uwaga`);
  naglowek.push('Najtańszy sklep', 'Najtańsza cena brutto (zł)', 'Różnica do najdroższej (zł)');
  const dane: Komorka[][] = wiersze.map((w) => {
    const p = w.pozycja;
    const r: Komorka[] = [
      p.nazwa,
      p.ilosc === null ? '' : liczba(String(p.ilosc)),
      JEDNOSTKI_ZAKUPU[p.jednostka],
    ];
    for (const s of sklepy) {
      const c = w.ceny.find((x) => x.sklepId === s.id);
      if (!c) {
        r.push('', '');
        continue;
      }
      const uwaga = c.powodBraku ? UWAGI_CENY[c.powodBraku] : c.nieaktualne ? 'nieaktualna' : '';
      r.push(c.bruttoGr === null ? '' : liczba(kwotaCsv(c.bruttoGr)), uwaga);
    }
    r.push(
      w.najtanszy ? nazwaSklepu(projekt, w.najtanszy.sklepId) : '',
      w.najtanszy ? liczba(kwotaCsv(w.najtanszy.bruttoGr)) : '',
      w.roznicaDoNajdrozszegoGr === null ? '' : liczba(kwotaCsv(w.roznicaDoNajdrozszegoGr)),
    );
    return r;
  });
  return zapiszCsv([naglowek, ...dane]);
}

const porownajTekst = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * CSV historii cen: wszystkie notowania projektu. Kolejność: rodzaj celu, id celu, id sklepu,
 * data malejąco, id notowania. Nazwa celu z cennika/materiałów (`kontekst`), bez niej — id.
 */
export function notowaniaCsv(
  projekt: Costs,
  kontekst: KontekstCelow = { cennik: null, materialy: null },
): string {
  const naglowek = [
    'Rodzaj celu',
    'Cel',
    'Sklep',
    'Data',
    'Cena (zł)',
    'Cena zawiera VAT',
    'Jednostka',
    'Źródło',
    'Uwaga do źródła',
    'Produkt',
    'Kod',
  ];
  const posortowane = [...(projekt.costs?.quotes ?? [])].sort(
    (a, b) =>
      porownajTekst(a.target.kind, b.target.kind) ||
      porownajTekst(a.target.id, b.target.id) ||
      porownajTekst(a.shopId, b.shopId) ||
      porownajTekst(b.date, a.date) ||
      porownajTekst(a.id, b.id),
  );
  const wiersze: Komorka[][] = posortowane.map((n) => [
    n.target.kind === 'material' ? 'materiał' : 'pozycja cennika',
    opisCelu(n.target, kontekst)?.nazwa ?? n.target.id,
    nazwaSklepu(projekt, n.shopId),
    n.date,
    liczba(kwotaCsv(n.amount)),
    n.includesVat ? 'tak' : 'nie',
    JEDNOSTKI_ZAKUPU[n.unit],
    ETYKIETY_ZRODLA[n.source.kind],
    n.source.note ?? '',
    n.product ?? '',
    n.code ?? '',
  ]);
  return zapiszCsv([naglowek, ...wiersze]);
}
