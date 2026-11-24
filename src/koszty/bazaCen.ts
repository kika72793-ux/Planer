import { z } from 'zod';
import type { CenaUzytkownika, Notowanie, Projekt } from '@/projekt/schemat';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { Cennik } from './cennik';
import type { JednostkaZakupu, ZestawMaterialow } from './materialy';
import { vatOdNetto } from './kwoty';

/**
 * Logika bazy cen (E18-01c, ADR-047): historia i aktualne notowania, brutto z VAT, zmiana ceny,
 * cena z notowania i ostrzeżenia. Czysta, tylko czyta projekt; kwoty w groszach (całkowite),
 * daty `RRRR-MM-DD`. Próg „może być nieaktualna” pochodzi z danych (`dane/ceny/baza-cen.json`,
 * `wczytajUstawieniaBazyCen`), nie z kodu. Bez pobierania stron sklepów.
 */

export type CelNotowania = Notowanie['target'];
type Sklep = NonNullable<NonNullable<Projekt['costs']>['shops']>[number];

export const schematUstawienBazyCen = z.strictObject({
  id: z.string().min(1),
  wersja: z.string().min(1),
  opis: z.string().min(1),
  /** Notowanie starsze niż tyle dni jest „może nieaktualne”. */
  dniAktualnosci: z.int().min(1).max(3650),
});
export type UstawieniaBazyCen = z.infer<typeof schematUstawienBazyCen>;

export function wczytajUstawieniaBazyCen(dane: unknown): Wynik<UstawieniaBazyCen, string> {
  const w = schematUstawienBazyCen.safeParse(dane);
  return w.success ? sukces(w.data) : porazka(w.error.issues.map((i) => i.message).join('; '));
}

/** Wejście do ostrzeżeń i rozpoznania celu: wczytane dane cennika i materiałów (albo `null`). */
export interface KontekstCelow {
  cennik: Pick<Cennik, 'pozycje'> | null;
  materialy: Pick<ZestawMaterialow, 'materialy'> | null;
}

export interface OpisCelu {
  nazwa: string;
  jednostka: JednostkaZakupu;
  /** Klucz stawki VAT (`vat-podstawowa`…), do `costs.vatRates` albo przepisów. */
  kluczStawki: string;
}

/** Cel w cenniku albo materiałach; nieznany (także klucze z prototypu) → `null`. */
export function opisCelu(cel: CelNotowania, k: KontekstCelow): OpisCelu | null {
  if (cel.kind === 'price-item') {
    const p = k.cennik?.pozycje.find((x) => x.id === cel.id);
    return p ? { nazwa: p.nazwa, jednostka: p.jednostka, kluczStawki: p.stawkaVat } : null;
  }
  const m = k.materialy?.materialy.find((x) => x.id === cel.id);
  return m ? { nazwa: m.nazwa, jednostka: m.jednostkaZakupu, kluczStawki: m.stawkaVat } : null;
}

const porownaj = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Kolejność historii: data malejąco, potem id rosnąco. */
const poDacieMalejaco = (a: Notowanie, b: Notowanie): number =>
  porownaj(b.date, a.date) || porownaj(a.id, b.id);

/** Historia notowań celu (opcjonalnie jednego sklepu): data malejąco, potem id. */
export function historiaCen(
  projekt: Pick<Projekt, 'costs'>,
  cel: CelNotowania,
  sklepId?: string,
): Notowanie[] {
  return (projekt.costs?.quotes ?? [])
    .filter(
      (n) =>
        n.target.kind === cel.kind &&
        n.target.id === cel.id &&
        (sklepId === undefined || n.shopId === sklepId),
    )
    .sort(poDacieMalejaco);
}

/** Dni od 1970-01-01 dla `RRRR-MM-DD` (UTC, bez stref czasowych). */
function numerDnia(dzien: string): number {
  const [r, m, d] = dzien.split('-').map(Number);
  return Math.round(Date.UTC(r ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000);
}

export interface AktualneNotowanie {
  sklepId: string;
  notowanie: Notowanie;
  wiekDni: number;
  nieaktualne: boolean;
}

/**
 * Najnowsze notowanie celu w każdym sklepie (kolejność sklepów jak w `costs.shops`). Notowania
 * z datą po `dzien` pomijamy (ostrzeżenie: `ostrzezeniaBazyCen`). `nieaktualne`: wiek > `dniAktualnosci`.
 */
export function aktualneNotowania(
  projekt: Pick<Projekt, 'costs'>,
  cel: CelNotowania,
  dzien: string,
  ustawienia: Pick<UstawieniaBazyCen, 'dniAktualnosci'>,
): AktualneNotowanie[] {
  const najnowsze = new Map<string, Notowanie>();
  for (const n of historiaCen(projekt, cel)) {
    if (n.date > dzien || najnowsze.has(n.shopId)) continue;
    najnowsze.set(n.shopId, n);
  }
  const dzis = numerDnia(dzien);
  const kolejnosc = new Map((projekt.costs?.shops ?? []).map((s, i) => [s.id, i] as const));
  return [...najnowsze]
    .map(([sklepId, notowanie]) => {
      const wiekDni = dzis - numerDnia(notowanie.date);
      return { sklepId, notowanie, wiekDni, nieaktualne: wiekDni > ustawienia.dniAktualnosci };
    })
    .sort(
      (a, b) =>
        (kolejnosc.get(a.sklepId) ?? Infinity) - (kolejnosc.get(b.sklepId) ?? Infinity) ||
        porownaj(a.sklepId, b.sklepId),
    );
}

/**
 * Cena brutto notowania w groszach (VAT jak w kosztorysie: połowa w górę). Notowanie z VAT →
 * kwota; netto bez znanej stawki → `null` („nieporównywalne”).
 */
export function bruttoNotowania(
  n: Pick<Notowanie, 'amount' | 'includesVat'>,
  stawkaBp: number | null | undefined,
): number | null {
  if (n.includesVat) return n.amount;
  if (stawkaBp === null || stawkaBp === undefined) return null;
  return n.amount + Number(vatOdNetto(BigInt(n.amount), stawkaBp));
}

export interface ZmianaCeny {
  roznicaGr: number;
  /** Zmiana względna w punktach bazowych (100 = 1 %), połowa od zera. */
  roznicaBp: number;
}

/**
 * Zmiana ceny między dwoma najnowszymi notowaniami `historia` (posortowanej jak `historiaCen`,
 * zwykle jednego sklepu: `historiaCen(p, cel, sklepId)`). Mniej niż dwa notowania, inny sklep,
 * jednostka albo podstawa VAT → `null` (nieporównywalne bez stawki).
 */
export function zmianaCeny(historia: readonly Notowanie[]): ZmianaCeny | null {
  const [nowe, stare] = historia;
  if (!nowe || !stare) return null;
  if (
    nowe.shopId !== stare.shopId ||
    nowe.unit !== stare.unit ||
    nowe.includesVat !== stare.includesVat
  ) {
    return null;
  }
  const roznica = nowe.amount - stare.amount;
  const licznik = 2n * BigInt(Math.abs(roznica)) * 10_000n + BigInt(stare.amount);
  const bp = Number(licznik / (2n * BigInt(stare.amount)));
  return { roznicaGr: roznica, roznicaBp: roznica < 0 && bp > 0 ? -bp : bp };
}

export const ETYKIETY_ZRODLA: Record<Notowanie['source']['kind'], string> = {
  receipt: 'paragon',
  shelf: 'cena z półki',
  website: 'strona sklepu',
  offer: 'oferta',
  phone: 'telefon',
  other: 'inne',
};

/** Opis źródła notowania: „<sklep>, <rodzaj źródła>”. */
export const opisZrodlaNotowania = (n: Pick<Notowanie, 'source'>, sklep: Pick<Sklep, 'name'>) =>
  `${sklep.name}, ${ETYKIETY_ZRODLA[n.source.kind]}`;

/** Nadpisanie ceny z notowania („Użyj w kosztorysie”): kwota, VAT, data i `quoteId` z notowania. */
export function cenaZNotowania(n: Notowanie, sklep: Pick<Sklep, 'name'>): CenaUzytkownika {
  return {
    amount: n.amount,
    includesVat: n.includesVat,
    date: n.date,
    source: opisZrodlaNotowania(n, sklep),
    quoteId: n.id,
  };
}

export type RodzajOstrzezeniaBazyCen =
  'nieznany-cel' | 'inna-jednostka' | 'data-z-przyszlosci' | 'usuniete-notowanie';

export interface OstrzezenieBazyCen {
  rodzaj: RodzajOstrzezeniaBazyCen;
  /** Id notowania, a dla `usuniete-notowanie` — klucz nadpisania ceny. */
  id: string;
  tekst: string;
}

/** Ostrzeżenia bazy cen, posortowane po rodzaju i id. Nic nie jest usuwane ani poprawiane. */
export function ostrzezeniaBazyCen(
  projekt: Pick<Projekt, 'costs'>,
  kontekst: KontekstCelow,
  dzien: string,
): OstrzezenieBazyCen[] {
  const costs = projekt.costs;
  const wynik: OstrzezenieBazyCen[] = [];
  for (const n of costs?.quotes ?? []) {
    const opis = opisCelu(n.target, kontekst);
    if (!opis) {
      wynik.push({
        rodzaj: 'nieznany-cel',
        id: n.id,
        tekst: `Notowanie „${n.id}” dotyczy pozycji spoza cennika i materiałów („${n.target.id}”).`,
      });
    } else if (opis.jednostka !== n.unit) {
      wynik.push({
        rodzaj: 'inna-jednostka',
        id: n.id,
        tekst: `Notowanie „${n.id}” w jednostce „${n.unit}”, a „${opis.nazwa}” liczymy w „${opis.jednostka}”.`,
      });
    }
    if (n.date > dzien) {
      wynik.push({
        rodzaj: 'data-z-przyszlosci',
        id: n.id,
        tekst: `Notowanie „${n.id}” ma datę z przyszłości (${n.date}).`,
      });
    }
  }
  const idNotowan = new Set((costs?.quotes ?? []).map((n) => n.id));
  for (const [klucz, cena] of Object.entries(costs?.prices ?? {})) {
    if (cena.quoteId !== undefined && !idNotowan.has(cena.quoteId)) {
      wynik.push({
        rodzaj: 'usuniete-notowanie',
        id: klucz,
        tekst: `Cena „${klucz}” pochodzi z notowania „${cena.quoteId}”, którego już nie ma.`,
      });
    }
  }
  return wynik.sort((a, b) => porownaj(a.rodzaj, b.rodzaj) || porownaj(a.id, b.id));
}
