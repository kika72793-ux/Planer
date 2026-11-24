import type { KLUCZE_STAWEK_VAT, Zalozenia } from '@/koszty/cennik';
import { DZIELNIK_JEDNOSTKI, type JednostkaCennika } from '@/koszty/jednostki';
import type { ZalozeniaPrzedmiaru } from '@/koszty/przedmiar';
import type { BladOperacji } from '@/projekt/operacje';
import {
  MAKS_BUDZETOW_ETAPOW,
  MAKS_CEN_UZYTKOWNIKA,
  MAKS_POZYCJI_WLASNYCH,
  MAKS_STAWEK_VAT,
  MAKS_STAWKI_BP,
  MAKS_WARIANTOW,
  MAKS_WYDATKOW,
  type Projekt,
} from '@/projekt/schemat';
import { wartoscRekordu } from '@/wspolne/rekord';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { opisBledu } from './bledy';
import { nazwaDoPliku } from './infoProjektu';

/**
 * Logika panelu „Kosztorys” (E17-02c, ADR-042) bez Reacta: nazwy regionów, założenia przedmiaru
 * z nadpisaniami fundamentu, parsowanie stawki VAT (%) i ilości pozycji własnej, losowe id.
 */

export const ZASTRZEZENIE_KOSZTORYSU =
  'Kosztorys orientacyjny — nie zastępuje kosztorysu inwestorskiego ani oferty wykonawcy.';

/** Województwa (kody TERYT) w liście regionów cen. */
export const NAZWA_REGIONU: Readonly<Record<string, string>> = {
  PL: 'cała Polska',
  '02': 'dolnośląskie',
  '04': 'kujawsko-pomorskie',
  '06': 'lubelskie',
  '08': 'lubuskie',
  '10': 'łódzkie',
  '12': 'małopolskie',
  '14': 'mazowieckie',
  '16': 'opolskie',
  '18': 'podkarpackie',
  '20': 'podlaskie',
  '22': 'pomorskie',
  '24': 'śląskie',
  '26': 'świętokrzyskie',
  '28': 'warmińsko-mazurskie',
  '30': 'wielkopolskie',
  '32': 'zachodniopomorskie',
};

export const NAZWA_JEDNOSTKI: Readonly<Record<JednostkaCennika, string>> = {
  m: 'm',
  m2: 'm²',
  m3: 'm³',
  szt: 'szt.',
  kpl: 'kpl.',
};

/**
 * Nazwy stawek VAT po polsku (recenzja etapu 17, D4) — bez liczb: stawki wpisuje użytkownik
 * (ADR-042), a ich wysokość wynika z przepisów, nie z interfejsu.
 */
export const NAZWA_STAWKI_VAT: Readonly<Record<(typeof KLUCZE_STAWEK_VAT)[number], string>> = {
  'vat-podstawowa': 'podstawowa',
  'vat-obnizona-budownictwo': 'obniżona — budownictwo mieszkaniowe',
};

/** Nazwa stawki VAT; nieznany klucz (np. z pliku projektu) — bez zmian. */
export const nazwaStawkiVat = (klucz: string): string =>
  wartoscRekordu<string>(NAZWA_STAWKI_VAT, klucz) ?? klucz;

/** Limity kolekcji kosztorysu (ścieżka w projekcie → komunikat dla użytkownika). */
const LIMITY_KOSZTORYSU: Readonly<Record<string, string>> = {
  'costs.expenses': `Najwyżej ${MAKS_WYDATKOW} wydatków — usuń niepotrzebny wydatek, żeby dodać nowy.`,
  'costs.items': `Najwyżej ${MAKS_POZYCJI_WLASNYCH} pozycji własnych.`,
  'costs.prices': `Najwyżej ${MAKS_CEN_UZYTKOWNIKA} własnych cen.`,
  'costs.vatRates': `Najwyżej ${MAKS_STAWEK_VAT} własnych stawek VAT.`,
  'costs.budget': `Najwyżej ${MAKS_BUDZETOW_ETAPOW} ręcznych planów etapów.`,
  'costs.variants': `Najwyżej ${MAKS_WARIANTOW} wybranych wariantów.`,
};

/**
 * Opis odrzuconej operacji kosztorysu (recenzja etapu 17, W5): przekroczenie limitu kolekcji
 * (`niepoprawny-wynik` z walidacji projektu, np. 2001. wydatek) → „Najwyżej 2000 wydatków…”
 * zamiast technicznego komunikatu schematu; pozostałe błędy — jak `opisBledu`.
 */
export function opisBleduKosztorysu(b: BladOperacji): string {
  if (b.kod === 'niepoprawny-wynik') {
    const limity = b.komunikaty.flatMap((k) => {
      const m = /^([\w.]+): (.*)$/.exec(k);
      const opis = m ? wartoscRekordu(LIMITY_KOSZTORYSU, m[1] ?? '') : undefined;
      return opis !== undefined && /<=\s*\d|Najwyżej/.test(m?.[2] ?? '') ? [opis] : [];
    });
    if (limity.length > 0) return [...new Set(limity)].join(' ');
  }
  return opisBledu(b);
}

/** Założenia przedmiaru: dane (`zalozenia.json`) z nadpisaniami fundamentu z projektu (`costs.foundation`). */
export function zalozeniaZProjektu(
  zalozenia: ZalozeniaPrzedmiaru | Zalozenia,
  costs: Projekt['costs'],
): ZalozeniaPrzedmiaru {
  const f = costs?.foundation;
  return {
    lawaSzerokoscMm: f?.footingWidth ?? zalozenia.lawaSzerokoscMm,
    lawaWysokoscMm: f?.footingHeight ?? zalozenia.lawaWysokoscMm,
    scianaFundamentowaGruboscMm: zalozenia.scianaFundamentowaGruboscMm,
    scianaFundamentowaWysokoscMm: f?.wallHeight ?? zalozenia.scianaFundamentowaWysokoscMm,
    gruboscScianBudynkowMm: zalozenia.gruboscScianBudynkowMm,
  };
}

/** Stawka VAT w punktach bazowych → „8,00 %”. */
export const formatujStawke = (bp: number): string =>
  `${Math.floor(bp / 100)},${String(bp % 100).padStart(2, '0')} %`;

/** Stawka VAT do edycji: „8” albo „8,5”. */
export const stawkaDoEdycji = (bp: number): string =>
  bp % 100 === 0 ? String(bp / 100) : formatujStawke(bp).replace(' %', '').replace(/0$/, '');

/** „8”, „8,5”, „23 %” → punkty bazowe (0…10 000, najwyżej 2 miejsca po przecinku). */
export function parsujStawke(tekst: string): Wynik<number> {
  const t = tekst.trim().replace(/\s*%$/, '');
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(t);
  if (!m) return porazka('Wpisz stawkę w procentach, np. 12,5.');
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
  return bp > MAKS_STAWKI_BP ? porazka('Stawka nie może przekraczać 100 %.') : sukces(bp);
}

/** Ilość w jednostce cennika („2,5”) → jednostki całkowite (mm, mm², mm³, szt.), bez zaokrągleń w górę. */
export function parsujIlosc(tekst: string, jednostka: JednostkaCennika): Wynik<number> {
  const m = /^(\d+)(?:[.,](\d{1,3}))?$/.exec(tekst.trim());
  if (!m) return porazka('Wpisz ilość, np. 12 albo 2,5.');
  const dzielnik = DZIELNIK_JEDNOSTKI[jednostka];
  const ulamek = jednostka === 'szt' || jednostka === 'kpl' ? '' : (m[2] ?? '');
  if (dzielnik === 1 && m[2] !== undefined)
    return porazka('Sztuki i komplety są liczbami całkowitymi.');
  const ilosc =
    Number(m[1]) * dzielnik +
    (ulamek ? Math.floor((Number(ulamek.padEnd(3, '0')) * dzielnik) / 1000) : 0);
  return Number.isSafeInteger(ilosc) && ilosc <= 1_000_000_000_000_000
    ? sukces(ilosc)
    : porazka('Ilość jest za duża.');
}

const ZNAKI = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Losowe id pozycji własnej `pozycja-<8 znaków>` (nie wraca po usunięciu). */
export function noweIdPozycji(zajete: ReadonlySet<string> = new Set()): string {
  for (;;) {
    const b = new Uint8Array(8);
    globalThis.crypto.getRandomValues(b);
    const id = `pozycja-${Array.from(b, (x) => ZNAKI[x % ZNAKI.length]).join('')}`;
    if (!zajete.has(id)) return id;
  }
}

/** Grosze → tekst do edycji w polu: „1500,00” (bez separatorów tysięcy i „zł”). */
export const kwotaDoEdycji = (gr: number): string =>
  `${Math.floor(gr / 100)},${String(gr % 100).padStart(2, '0')}`;

/** Rodzaj pliku eksportu kosztorysu (E17-05c). */
export type RodzajEksportu = 'kosztorys' | 'wydatki' | 'budzet';

/**
 * Nazwa pliku CSV: `kosztorys-<projekt>-<RRRR-MM-DD>.csv`; wydatki i budżet z przyrostkiem
 * (`…-wydatki.csv`, `…-budzet.csv`). `<projekt>` to numer działki (jak w PDF kosztorysu).
 */
export function nazwaPlikuCsv(
  rodzaj: RodzajEksportu | 'finanse',
  nazwaProjektu: string | null | undefined,
  data: string,
): string {
  const nazwa = nazwaDoPliku(nazwaProjektu ?? undefined) ?? 'projekt';
  return `kosztorys-${nazwa}-${data}${rodzaj === 'kosztorys' ? '' : `-${rodzaj}`}.csv`;
}
