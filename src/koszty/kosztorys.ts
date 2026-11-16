import { informacjaOStawce } from '@/reguly/stawki';
import type { Zestaw } from '@/reguly/schemat';
import type { CenaUzytkownika, Projekt } from '@/projekt/schemat';
import { wartoscRekordu } from '@/wspolne/rekord';
import type { Cena, Cennik, PozycjaCennika } from './cennik';
import { opisZrodlaNotowania } from './bazaCen';
import { MIARA_JEDNOSTKI, type JednostkaCennika, type RodzajElementu } from './jednostki';
import { formatujKwote, mnozKwote, rozbijBrutto, vatOdNetto } from './kwoty';
import type { DopasowaniePozycji, PozycjaPrzedmiaru } from './przedmiar';

/**
 * Kosztorys uproszczony (E17-02b, ADR-042): przedmiar × cennik. Ceny: użytkownik → cennik dla
 * regionu (najnowsza data) → cennik `PL` → brak. Stawka VAT: użytkownik (`costs.vatRates`) →
 * zweryfikowana reguła (`informacjaOStawce`) → brak (pozycja w netto, kosztorys „niepełny”).
 * Wartość pozycji liczona raz (BigInt, połowa w górę), sumy to sumy zaokrąglonych pozycji.
 */

export interface WariantMaterialowy {
  id: string;
  /** Pozycje cennika (id), które wariant wybiera dla elementu grupy. */
  pozycje: readonly string[];
  domyslny?: boolean;
}

export interface GrupaWariantow {
  id: string;
  element: RodzajElementu;
  warianty: readonly WariantMaterialowy[];
}

export interface OpcjeKosztorysu {
  /** Grupy wariantów (E17-04); bez nich elementy liczone ze wszystkich pozycji cennika. */
  warianty?: readonly GrupaWariantow[];
}

export type PochodzenieCeny = 'uzytkownik' | 'cennik-region' | 'cennik-pl';
export type ZrodloStawki = 'uzytkownik' | 'przepisy' | 'brak';

export interface CenaPozycji {
  kwotaGr: number;
  zawieraVat: boolean;
  pochodzenie: PochodzenieCeny;
  data: string;
  /** Opis źródła; plakietka „przykładowa” wynika z `rodzajZrodla`. */
  zrodlo: string | null;
  rodzajZrodla: Cena['zrodlo']['rodzaj'] | 'uzytkownik' | 'notowanie';
}

export interface PozycjaKosztorysu {
  klucz: string;
  zrodlo: 'przedmiar' | 'wlasna';
  przedmiarKlucz?: string;
  pozycjaCennikaId?: string;
  nazwa: string;
  element?: RodzajElementu;
  rodzaj: PozycjaCennika['rodzaj'] | 'wlasna';
  etap: string;
  jednostka: JednostkaCennika;
  /** Ilość w jednostkach całkowitych (mm, mm², mm³, szt). */
  ilosc: number;
  zapasBp: number;
  cena: CenaPozycji | null;
  stawka: { klucz: string; bp: number | null; zrodlo: ZrodloStawki };
  nettoGr: number;
  vatGr: number;
  bruttoGr: number;
  ostrzezenia: string[];
}

export interface Sumy {
  nettoGr: number;
  vatGr: number;
  bruttoGr: number;
}

export interface SumyEtapu extends Sumy {
  etap: string;
  pozycji: number;
}

export interface Kosztorys {
  pozycje: PozycjaKosztorysu[];
  etapy: SumyEtapu[];
  perElement: Record<string, Sumy>;
  perRodzaj: Record<string, Sumy>;
  razem: Sumy;
  /**
   * Są pozycje bez ceny, bez stawki VAT albo z kwotą poza zakresem (albo suma poza zakresem)
   * — sumy nie są kompletne.
   */
  niepelny: boolean;
  bezCeny: string[];
  bezStawki: string[];
  /**
   * Klucze pozycji, których kwota przekroczyła 2⁵³ − 1 gr i została ograniczona (netto + VAT
   * może się wtedy nie zgadzać z brutto). Sumy poza zakresem dają ostrzeżenie i `niepelny`.
   */
  pozaZakresem: string[];
  ostrzezenia: string[];
}

const WAGI: readonly (readonly [keyof DopasowaniePozycji, number])[] = [
  ['catalogId', 8],
  ['wykonczenie', 4],
  ['kategoria', 2],
  ['rodzajOtworu', 1],
];

/** Waga dopasowania pozycji cennika do pozycji przedmiaru; `null` — nie pasuje. */
function dopasuj(c: PozycjaCennika, p: DopasowaniePozycji): number | null {
  let waga = 0;
  for (const [pole, w] of WAGI) {
    const chce = c.dopasowanie?.[pole];
    if (chce === undefined) continue;
    if (p[pole] !== chce) return null;
    waga += w;
  }
  return waga;
}

/**
 * Pozycje cennika dla pozycji przedmiaru: spośród pasujących, w każdym rodzaju (materiał,
 * robocizna, komplet) najbardziej szczegółowa (pierwsza w cenniku przy remisie).
 */
function pozycjeCennika(
  p: PozycjaPrzedmiaru,
  cennik: Cennik,
  dozwolone: ReadonlySet<string> | undefined,
): PozycjaCennika[] {
  const najlepsze = new Map<string, { c: PozycjaCennika; waga: number }>();
  for (const c of cennik.pozycje) {
    if (c.element !== p.element || c.wycofana === true) continue;
    // Pozycje wariantów (alternatywy) liczymy tylko, gdy wybiera je wariant elementu.
    if (dozwolone ? !dozwolone.has(c.id) : c.wariant === true) continue;
    const waga = dopasuj(c, p.dopasowanie);
    if (waga === null) continue;
    const dotychczas = najlepsze.get(c.rodzaj);
    if (!dotychczas || waga > dotychczas.waga) najlepsze.set(c.rodzaj, { c, waga });
  }
  return [...najlepsze.values()].map((x) => x.c);
}

/** Wybrany wariant grupy: z `costs.variants`, a gdy brak/nieznany — domyślny albo pierwszy. */
function wybranyWariant(
  g: GrupaWariantow,
  wybor: string | undefined,
): WariantMaterialowy | undefined {
  return (
    g.warianty.find((w) => w.id === wybor) ?? g.warianty.find((w) => w.domyslny) ?? g.warianty[0]
  );
}

function cenaZCennika(c: PozycjaCennika, region: string): CenaPozycji | null {
  const najnowsza = (lista: Cena[]) =>
    lista.reduce<Cena | null>((a, x) => (a === null || x.data > a.data ? x : a), null);
  const wRegionie = region === 'PL' ? null : najnowsza(c.ceny.filter((x) => x.region === region));
  const wybrana = wRegionie ?? najnowsza(c.ceny.filter((x) => x.region === 'PL'));
  if (!wybrana) return null;
  return {
    kwotaGr: wybrana.kwotaGr,
    zawieraVat: wybrana.zawieraVat,
    pochodzenie: wRegionie ? 'cennik-region' : 'cennik-pl',
    data: wybrana.data,
    zrodlo: wybrana.zrodlo.opis ?? null,
    rodzajZrodla: wybrana.zrodlo.rodzaj,
  };
}

/**
 * Nadpisanie użytkownika. Z `quoteId` istniejącego notowania: `rodzajZrodla` „notowanie”, a w
 * `zrodlo` nazwa sklepu (z bieżącej bazy cen); bez notowania — jak zwykłe nadpisanie.
 */
function cenaUzytkownika(u: CenaUzytkownika, costs: Projekt['costs']): CenaPozycji {
  const n = u.quoteId === undefined ? undefined : costs?.quotes?.find((x) => x.id === u.quoteId);
  const sklep = n ? costs?.shops?.find((s) => s.id === n.shopId) : undefined;
  return {
    kwotaGr: u.amount,
    zawieraVat: u.includesVat,
    pochodzenie: 'uzytkownik',
    data: u.date,
    zrodlo: n && sklep ? opisZrodlaNotowania(n, sklep) : (u.source ?? null),
    rodzajZrodla: n && sklep ? 'notowanie' : 'uzytkownik',
  };
}

interface Rozliczenie {
  netto: bigint;
  vat: bigint;
  brutto: bigint;
}

/** Netto, VAT i brutto pozycji z wartości `wartosc` (cena z VAT albo bez) i stawki. */
function rozlicz(wartosc: bigint, zawieraVat: boolean, bp: number | null): Rozliczenie {
  if (bp === null) return { netto: wartosc, vat: 0n, brutto: wartosc };
  if (zawieraVat) {
    const { nettoGr, vatGr } = rozbijBrutto(wartosc, bp);
    return { netto: nettoGr, vat: vatGr, brutto: wartosc };
  }
  const vat = vatOdNetto(wartosc, bp);
  return { netto: wartosc, vat, brutto: wartosc + vat };
}

const BEZ_ZAPASU = 0;

function dodaj(a: { n: bigint; v: bigint; b: bigint }, x: Rozliczenie) {
  a.n += x.netto;
  a.v += x.vat;
  a.b += x.brutto;
}

const MAKS = BigInt(Number.MAX_SAFE_INTEGER);

/** `bigint` → `number`; powyżej 2⁵³ − 1 ograniczona, z ostrzeżeniem i wywołaniem `poza`. */
const liczba = (x: bigint, ostrzezenia: string[], gdzie: string, poza: () => void): number => {
  if (x > MAKS) {
    ostrzezenia.push(
      `Kwota poza zakresem (${gdzie}) — ograniczona do największej liczby całkowitej`,
    );
    poza();
    return Number.MAX_SAFE_INTEGER;
  }
  return Number(x);
};

/**
 * Kosztorys z przedmiaru i cennika. `projekt.costs` (opcjonalne) dostarcza region, nadpisania
 * cen, stawki VAT, wybór wariantów i pozycje własne; `vat` — zestaw `reguly/VAT.json` (albo
 * `null`), `dzien` (RRRR-MM-DD) — dzień obowiązywania stawek. Bez `costs` region to `PL`.
 */
export function kosztorys(
  przedmiar: readonly PozycjaPrzedmiaru[],
  cennik: Cennik,
  projekt: Pick<Projekt, 'costs'>,
  vat: Zestaw | null,
  dzien: string,
  opcje: OpcjeKosztorysu = {},
): Kosztorys {
  const costs = projekt.costs;
  const region = costs?.region ?? 'PL';
  const ostrzezenia: string[] = [];
  const pozaZakresem = new Set<string>();
  let sumaPozaZakresem = false;
  if (costs && costs.priceSetId !== cennik.id) {
    ostrzezenia.push(`Kosztorys wskazuje cennik „${costs.priceSetId}”, użyto „${cennik.id}”`);
  }

  const stawki = new Map<string, { bp: number | null; zrodlo: ZrodloStawki }>();
  const stawka = (klucz: string) => {
    let s = stawki.get(klucz);
    if (!s) {
      const uzytkownika = wartoscRekordu(costs?.vatRates, klucz);
      if (uzytkownika !== undefined) s = { bp: uzytkownika, zrodlo: 'uzytkownik' };
      else {
        const info = vat ? informacjaOStawce(vat, klucz, dzien) : null;
        s =
          info?.status === 'znana'
            ? { bp: info.stawkaBp, zrodlo: 'przepisy' }
            : { bp: null, zrodlo: 'brak' };
      }
      stawki.set(klucz, s);
    }
    return { klucz, ...s };
  };

  const dozwolonePerElement = new Map<RodzajElementu, Set<string>>();
  for (const g of opcje.warianty ?? []) {
    const w = wybranyWariant(g, wartoscRekordu(costs?.variants, g.id));
    if (w) dozwolonePerElement.set(g.element, new Set(w.pozycje));
  }

  const pozycje: PozycjaKosztorysu[] = [];
  const zbuduj = (
    baza: Pick<
      PozycjaKosztorysu,
      'klucz' | 'zrodlo' | 'nazwa' | 'rodzaj' | 'etap' | 'jednostka' | 'ilosc' | 'zapasBp'
    > &
      Partial<Pick<PozycjaKosztorysu, 'przedmiarKlucz' | 'pozycjaCennikaId' | 'element'>>,
    cena: CenaPozycji | null,
    kluczStawki: string,
    ostrzezeniaPozycji: string[],
  ) => {
    const st = stawka(kluczStawki);
    let r: Rozliczenie = { netto: 0n, vat: 0n, brutto: 0n };
    if (cena) {
      const wartosc = mnozKwote(baza.ilosc, baza.jednostka, cena.kwotaGr, baza.zapasBp);
      r = rozlicz(wartosc, cena.zawieraVat, st.bp);
      if (st.bp === null) {
        ostrzezeniaPozycji.push(
          cena.zawieraVat
            ? 'Cena z VAT bez znanej stawki — pozycja w netto'
            : 'Brak stawki VAT — pozycja w netto',
        );
      }
    } else {
      ostrzezeniaPozycji.push('Brak ceny — wpisz swoją');
    }
    const poza = () => pozaZakresem.add(baza.klucz);
    pozycje.push({
      ...baza,
      cena,
      stawka: st,
      nettoGr: liczba(r.netto, ostrzezeniaPozycji, baza.klucz, poza),
      vatGr: liczba(r.vat, ostrzezeniaPozycji, baza.klucz, poza),
      bruttoGr: liczba(r.brutto, ostrzezeniaPozycji, baza.klucz, poza),
      ostrzezenia: ostrzezeniaPozycji,
    });
  };

  for (const p of przedmiar) {
    const wybrane = pozycjeCennika(p, cennik, dozwolonePerElement.get(p.element));
    if (wybrane.length === 0) {
      ostrzezenia.push(`Brak pozycji cennika dla „${p.klucz}” (${p.element})`);
      continue;
    }
    for (const c of wybrane) {
      const miara = MIARA_JEDNOSTKI[c.jednostka];
      const ilosc = c.jednostka === 'kpl' ? (p.miary.sztuki ?? 1) : (p.miary[miara] ?? 0);
      const uz = wartoscRekordu(costs?.prices, c.id);
      zbuduj(
        {
          klucz: `${p.klucz}|${c.id}`,
          zrodlo: 'przedmiar',
          przedmiarKlucz: p.klucz,
          pozycjaCennikaId: c.id,
          nazwa: c.nazwa,
          element: c.element,
          rodzaj: c.rodzaj,
          etap: c.etap,
          jednostka: c.jednostka,
          ilosc,
          zapasBp: c.zapasBp ?? BEZ_ZAPASU,
        },
        uz ? cenaUzytkownika(uz, costs) : cenaZCennika(c, region),
        c.stawkaVat,
        [...p.ostrzezenia],
      );
    }
  }

  for (const it of costs?.items ?? []) {
    zbuduj(
      {
        klucz: `wlasna/${it.id}`,
        zrodlo: 'wlasna',
        nazwa: it.name,
        rodzaj: 'wlasna',
        etap: it.stageId,
        jednostka: it.unit,
        ilosc: it.quantity,
        zapasBp: BEZ_ZAPASU,
      },
      {
        kwotaGr: it.unitPrice,
        zawieraVat: it.includesVat,
        pochodzenie: 'uzytkownik',
        data: '',
        zrodlo: null,
        rodzajZrodla: 'uzytkownik',
      },
      it.vatKey ?? 'brak-klucza',
      [],
    );
  }

  const grupa = <K extends string>(klucz: (p: PozycjaKosztorysu) => K) => {
    const m = new Map<K, { n: bigint; v: bigint; b: bigint; ile: number }>();
    for (const p of pozycje) {
      const a = m.get(klucz(p)) ?? { n: 0n, v: 0n, b: 0n, ile: 0 };
      dodaj(a, { netto: BigInt(p.nettoGr), vat: BigInt(p.vatGr), brutto: BigInt(p.bruttoGr) });
      a.ile++;
      m.set(klucz(p), a);
    }
    return m;
  };
  const sumaPoza = () => {
    sumaPozaZakresem = true;
  };
  const sumy = (a: { n: bigint; v: bigint; b: bigint }, gdzie: string): Sumy => ({
    nettoGr: liczba(a.n, ostrzezenia, gdzie, sumaPoza),
    vatGr: liczba(a.v, ostrzezenia, gdzie, sumaPoza),
    bruttoGr: liczba(a.b, ostrzezenia, gdzie, sumaPoza),
  });
  const doRekordu = (m: Map<string, { n: bigint; v: bigint; b: bigint; ile: number }>, g: string) =>
    Object.fromEntries([...m].map(([k, a]) => [k, sumy(a, `${g} ${k}`)] as const));

  const razemA = { n: 0n, v: 0n, b: 0n };
  for (const p of pozycje) {
    dodaj(razemA, { netto: BigInt(p.nettoGr), vat: BigInt(p.vatGr), brutto: BigInt(p.bruttoGr) });
  }
  const bezCeny = pozycje.filter((p) => p.cena === null).map((p) => p.klucz);
  const bezStawki = pozycje
    .filter((p) => p.cena !== null && p.stawka.bp === null)
    .map((p) => p.klucz);

  const etapy = [...grupa((p) => p.etap)].map(([etap, a]) => ({
    etap,
    pozycji: a.ile,
    ...sumy(a, `etap ${etap}`),
  }));
  const perElement = doRekordu(
    grupa((p) => p.element ?? 'wlasna'),
    'element',
  );
  const perRodzaj = doRekordu(
    grupa((p) => p.rodzaj),
    'rodzaj',
  );
  const razem = sumy(razemA, 'razem');
  return {
    pozycje,
    etapy,
    perElement,
    perRodzaj,
    razem,
    niepelny:
      bezCeny.length > 0 || bezStawki.length > 0 || pozaZakresem.size > 0 || sumaPozaZakresem,
    bezCeny,
    bezStawki,
    pozaZakresem: [...pozaZakresem],
    ostrzezenia,
  };
}

/** Wiersz podsumowania do tekstu (np. do podglądu): „brutto 1 234,56 zł (niepełny)”. */
export function opisSum(k: Kosztorys): string {
  return `brutto ${formatujKwote(k.razem.bruttoGr)}${k.niepelny ? ' (niepełny)' : ''}`;
}
