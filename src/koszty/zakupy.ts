import type { Notowanie, Projekt } from '@/projekt/schemat';
import { aktualneNotowania, bruttoNotowania, type UstawieniaBazyCen } from './bazaCen';
import { vatOdNetto } from './kwoty';
import type { JednostkaZakupu, Material, ZestawMaterialow } from './materialy';
import { kluczBrakuNormy } from './materialy';
import type { Miara } from './jednostki';
import type { PozycjaPrzedmiaru } from './przedmiar';

/**
 * Lista zakupów, porównanie cen i koszyki (E18-02b, ADR-047). Czysta: czyta projekt, przedmiar
 * i dane materiałów. Ilości całkowite (jednostki zakupu), kwoty w groszach; iloczyny na `BigInt`.
 * Brak normy zużycia nie jest zgadywany: pozycja bez normy ma `ilosc: null` i miary przedmiaru
 * („wpisz zużycie”). Żadnego pobierania stron sklepów.
 */

/** Ile miar podstawowych (mm, mm², mm³, szt.) mieści się w jednostce, w której podaje się normę. */
const DZIELNIK_MIARY: Readonly<Record<Miara, bigint>> = {
  dlugoscMm: 1000n,
  poleMm2: 1_000_000n,
  objetoscMm3: 1_000_000_000n,
  sztuki: 1n,
};

const PB = 10_000n;
const MAKS_BEZPIECZNA = BigInt(Number.MAX_SAFE_INTEGER);
/** Stawka VAT dostawy (dostawa podana netto). */
export const KLUCZ_STAWKI_DOSTAWY = 'vat-podstawowa';
/** Najwięcej sklepów w przeglądzie podzbiorów trybu `najtaniej` (limit schematu: 12). */
export const MAKS_SKLEPOW_PRZEGLADU = 12;

export type ZrodloIlosci = 'norma-z-danych' | 'norma-wpisana' | 'ilosc-wpisana' | 'brak-normy';

export interface MiaraBezNormy {
  /** Klucz wpisu `doUzupelnienia` (`<materiał>-<element>`). */
  klucz: string;
  element: string;
  miara: Miara;
  /** Wartość w mm, mm², mm³ albo sztukach. */
  wartosc: number;
}

export interface PozycjaZakupu {
  materialId: string;
  nazwa: string;
  jednostka: JednostkaZakupu;
  stawkaVat: string;
  zapasBp: number;
  zrodloIlosci: ZrodloIlosci;
  /** Ilość do kupienia w jednostce zakupu; `null` — brak normy („wpisz zużycie”) albo za duża. */
  ilosc: number | null;
  /** Miary przedmiaru, dla których nie ma normy (przy `brak-normy` — wszystkie). */
  bezNormy: MiaraBezNormy[];
  kupione: boolean;
  /** Sklep wybrany ręcznie (`purchases[].shopId`). */
  sklepId: string | null;
  ostrzezenia: string[];
}

function zakup(projekt: Pick<Projekt, 'costs'>, id: string) {
  const z = projekt.costs?.purchases;
  return z && Object.hasOwn(z, id) ? z[id] : undefined;
}

const pasuje = (z: Material['zrodla'][number], p: PozycjaPrzedmiaru): boolean => {
  if (z.element !== p.element || p.miary[z.miara] === undefined) return false;
  const d = z.dopasowanie;
  return (
    !d ||
    (['wykonczenie', 'catalogId', 'kategoria', 'rodzajOtworu'] as const).every(
      (k) => d[k] === undefined || d[k] === p.dopasowanie[k],
    )
  );
};

/**
 * Lista zakupów: materiały, których elementy występują w przedmiarze (albo mają wpisaną ilość).
 * Ilość = ⌈Σ miara · ilosc · (10000 + zapasBp) / (na · dzielnik · 10000)⌉ (jeden zaokrąglający
 * ułamek na materiał, na `BigInt`). `purchases[].usage` zastępuje normę z danych, `quantity` —
 * całą ilość. Kolejność jak w zestawie materiałów.
 */
export function listaZakupow(
  pozycje: readonly PozycjaPrzedmiaru[],
  materialy: Pick<ZestawMaterialow, 'materialy'>,
  projekt: Pick<Projekt, 'costs'>,
): PozycjaZakupu[] {
  const wynik: PozycjaZakupu[] = [];
  for (const m of materialy.materialy) {
    const z = zakup(projekt, m.id);
    const zapasBp = m.zapasBp ?? 0;
    // ułamek licznik/mianownik sumy po źródłach z normą
    let licznik = 0n;
    let mianownik = 1n;
    let znalezione = false;
    let zNorma = 0;
    const bezNormy: MiaraBezNormy[] = [];
    for (const zr of m.zrodla) {
      const trafione = pozycje.filter((p) => pasuje(zr, p));
      if (trafione.length === 0) continue;
      znalezione = true;
      const suma = trafione.reduce((s, p) => s + BigInt(p.miary[zr.miara] ?? 0), 0n);
      const norma = z?.usage ? { ilosc: z.usage.qty, na: z.usage.per } : zr.zuzycie;
      if (!norma) {
        bezNormy.push({
          klucz: kluczBrakuNormy(m.id, zr.element),
          element: zr.element,
          miara: zr.miara,
          wartosc: Number(suma),
        });
        continue;
      }
      zNorma += 1;
      const l = suma * BigInt(norma.ilosc) * (PB + BigInt(zapasBp));
      const mian = BigInt(norma.na) * DZIELNIK_MIARY[zr.miara] * PB;
      licznik = licznik * mian + l * mianownik;
      mianownik *= mian;
    }
    if (!znalezione && z?.quantity === undefined) continue;

    const ostrzezenia: string[] = [];
    let ilosc: number | null = null;
    let zrodloIlosci: ZrodloIlosci;
    if (z?.quantity !== undefined) {
      zrodloIlosci = 'ilosc-wpisana';
      ilosc = z.quantity;
    } else if (zNorma > 0) {
      zrodloIlosci = z?.usage ? 'norma-wpisana' : 'norma-z-danych';
      const calkowita = (licznik + mianownik - 1n) / mianownik;
      if (calkowita > MAKS_BEZPIECZNA) {
        ostrzezenia.push('Ilość jest zbyt duża, żeby ją zapisać dokładnie — wpisz ilość ręcznie.');
      } else ilosc = Number(calkowita);
      if (bezNormy.length > 0) {
        ostrzezenia.push('Ilość nie obejmuje elementów bez normy zużycia — uzupełnij zużycie.');
      }
    } else {
      zrodloIlosci = 'brak-normy';
    }
    wynik.push({
      materialId: m.id,
      nazwa: m.nazwa,
      jednostka: m.jednostkaZakupu,
      stawkaVat: m.stawkaVat,
      zapasBp,
      zrodloIlosci,
      ilosc,
      bezNormy: zrodloIlosci === 'ilosc-wpisana' ? [] : bezNormy,
      kupione: z?.bought === true,
      sklepId: z?.shopId ?? null,
      ostrzezenia,
    });
  }
  return wynik;
}

export type StawkiVat = Readonly<Record<string, number | null | undefined>>;

export interface OpcjeCen {
  /** Notowania starsze niż próg (`dniAktualnosci`) wchodzą do „najtańszego” i koszyków. */
  takzeNieaktualne?: boolean;
}

export type PowodBrakuCeny = 'netto-bez-stawki' | 'inna-jednostka';

export interface CenaWSklepie {
  sklepId: string;
  notowanieId: string;
  wiekDni: number;
  nieaktualne: boolean;
  /** Cena brutto za jednostkę zakupu (gr); `null` — nie da się porównać (`powodBraku`). */
  bruttoGr: number | null;
  powodBraku?: PowodBrakuCeny;
  /** Ilość · cena brutto (gr); `null` bez ilości albo bez ceny. */
  wartoscGr: bigint | null;
}

export interface WierszPorownania {
  materialId: string;
  pozycja: PozycjaZakupu;
  /** Najnowsze notowanie w każdym sklepie (kolejność sklepów projektu). */
  ceny: CenaWSklepie[];
  /** Najtańszy sklep wśród cen użytecznych (remis: wcześniejszy w liście sklepów). */
  najtanszy: { sklepId: string; bruttoGr: number } | null;
  /** Najdroższa − najtańsza cena jednostkowa (gr); `null` bez dwóch cen użytecznych. */
  roznicaDoNajdrozszegoGr: number | null;
  /** To samo dla wartości pozycji; `null` bez ilości. */
  roznicaWartosciGr: bigint | null;
  /** Brak jakiegokolwiek notowania materiału. */
  brakNotowania: boolean;
}

/** Cena nadaje się do porównania i koszyków. */
const uzyteczna = (c: CenaWSklepie, opcje?: OpcjeCen): boolean =>
  c.bruttoGr !== null && (opcje?.takzeNieaktualne === true || !c.nieaktualne);

/**
 * Porównanie cen brutto per materiał i sklep. `stawki` — klucz stawki → punkty bazowe (z `costs.
 * vatRates` i przepisów); netto bez stawki → „nieporównywalne”. Notowanie w innej jednostce niż
 * jednostka zakupu jest pokazane, ale nie liczone.
 */
export function porownanie(
  lista: readonly PozycjaZakupu[],
  projekt: Pick<Projekt, 'costs'>,
  stawki: StawkiVat,
  dzien: string,
  ustawienia: Pick<UstawieniaBazyCen, 'dniAktualnosci'>,
  opcje?: OpcjeCen,
): WierszPorownania[] {
  // Notowania pogrupowane po materiale raz (zamiast przeglądu wszystkich dla każdego materiału).
  const grupy = new Map<string, Notowanie[]>();
  for (const n of projekt.costs?.quotes ?? []) {
    if (n.target.kind !== 'material') continue;
    const g = grupy.get(n.target.id);
    if (g) g.push(n);
    else grupy.set(n.target.id, [n]);
  }
  return lista.map((pozycja) => {
    const aktualne = aktualneNotowania(
      { costs: projekt.costs && { ...projekt.costs, quotes: grupy.get(pozycja.materialId) ?? [] } },
      { kind: 'material', id: pozycja.materialId },
      dzien,
      ustawienia,
    );
    const stawka = Object.hasOwn(stawki, pozycja.stawkaVat) ? stawki[pozycja.stawkaVat] : null;
    const ceny: CenaWSklepie[] = aktualne.map((a) => {
      const n = a.notowanie;
      let bruttoGr: number | null = null;
      let powodBraku: PowodBrakuCeny | undefined;
      if (n.unit !== pozycja.jednostka) powodBraku = 'inna-jednostka';
      else {
        bruttoGr = bruttoNotowania(n, stawka);
        if (bruttoGr === null) powodBraku = 'netto-bez-stawki';
      }
      return {
        sklepId: a.sklepId,
        notowanieId: n.id,
        wiekDni: a.wiekDni,
        nieaktualne: a.nieaktualne,
        bruttoGr,
        ...(powodBraku ? { powodBraku } : {}),
        wartoscGr:
          bruttoGr !== null && pozycja.ilosc !== null
            ? BigInt(pozycja.ilosc) * BigInt(bruttoGr)
            : null,
      };
    });
    const uzyte = ceny.filter((c) => uzyteczna(c, opcje));
    let najtanszy: WierszPorownania['najtanszy'] = null;
    let najdrozsza = 0;
    for (const c of uzyte) {
      const b = c.bruttoGr as number;
      if (!najtanszy || b < najtanszy.bruttoGr) najtanszy = { sklepId: c.sklepId, bruttoGr: b };
      if (b > najdrozsza) najdrozsza = b;
    }
    const roznica = najtanszy && uzyte.length > 1 ? najdrozsza - najtanszy.bruttoGr : null;
    return {
      materialId: pozycja.materialId,
      pozycja,
      ceny,
      najtanszy,
      roznicaDoNajdrozszegoGr: roznica,
      roznicaWartosciGr:
        roznica !== null && pozycja.ilosc !== null ? BigInt(pozycja.ilosc) * BigInt(roznica) : null,
      brakNotowania: ceny.length === 0,
    };
  });
}

export type TrybKoszyka = 'jeden-sklep' | 'najtaniej' | 'reczny';

export interface PozycjaKoszyka {
  materialId: string;
  ilosc: number;
  cenaGr: number;
  wartoscGr: bigint;
  notowanieId: string;
  nieaktualne: boolean;
}

export interface Koszyk {
  sklepId: string;
  pozycje: PozycjaKoszyka[];
  sumaPozycjiGr: bigint;
  /** Dostawa brutto (gr); 0 bez kosztu dostawy; `null` — dostawa netto bez znanej stawki VAT. */
  dostawaGr: number | null;
  /** Pozycje + dostawa; `null`, gdy dostawa nieznana. */
  suma: bigint | null;
  /** Materiały do kupienia bez użytecznej ceny w tym sklepie. */
  brakujace: string[];
  /** Koszyk obejmuje wszystkie materiały z ceną i ilością (jeden sklep załatwia całość). */
  komplet: boolean;
}

export interface WynikKoszykow {
  tryb: TrybKoszyka;
  koszyki: Koszyk[];
  /** Do kupienia (bez kupionych), ilość znana, ale bez użytecznej ceny w żadnym dostępnym sklepie. */
  bezCeny: string[];
  /** Do kupienia bez ilości (brak normy). */
  bezIlosci: string[];
  /** Tryb `reczny`: do kupienia z ilością, ale bez wybranego sklepu. */
  nieprzypisane: string[];
  /** Pozycje oznaczone „kupione” — poza koszykami i sumą. */
  kupione: string[];
  /** Suma „do kupienia” (koszyki trybów `najtaniej`, `reczny`); `null` w `jeden-sklep` lub bez dostawy. */
  sumaDoKupieniaGr: bigint | null;
  ostrzezenia: string[];
}

type Sklep = NonNullable<NonNullable<Projekt['costs']>['shops']>[number];

/** Dostawa brutto sklepu; `null` — netto bez stawki. */
function dostawa(s: Sklep, stawki: StawkiVat): number | null {
  const d = s.delivery;
  if (!d) return 0;
  if (d.includesVat) return d.amount;
  const st = Object.hasOwn(stawki, KLUCZ_STAWKI_DOSTAWY) ? stawki[KLUCZ_STAWKI_DOSTAWY] : null;
  if (st === null || st === undefined) return null;
  return d.amount + Number(vatOdNetto(BigInt(d.amount), st));
}

function zloz(
  sklepId: string,
  pozycje: PozycjaKoszyka[],
  dost: number | null,
  brakujace: string[],
  komplet: boolean,
): Koszyk {
  const sumaPozycjiGr = pozycje.reduce((s, p) => s + p.wartoscGr, 0n);
  return {
    sklepId,
    pozycje,
    sumaPozycjiGr,
    dostawaGr: dost,
    suma: dost === null ? null : sumaPozycjiGr + BigInt(dost),
    brakujace,
    komplet,
  };
}

/** Pozycja koszyka z ceny sklepu (`null` bez ilości albo użytecznej ceny). */
function wPozycje(w: WierszPorownania, c: CenaWSklepie): PozycjaKoszyka | null {
  if (w.pozycja.ilosc === null || c.bruttoGr === null || c.wartoscGr === null) return null;
  return {
    materialId: w.materialId,
    ilosc: w.pozycja.ilosc,
    cenaGr: c.bruttoGr,
    wartoscGr: c.wartoscGr,
    notowanieId: c.notowanieId,
    nieaktualne: c.nieaktualne,
  };
}

const sumaKoszykow = (koszyki: readonly Koszyk[]): bigint | null =>
  koszyki.some((k) => k.suma === null) ? null : koszyki.reduce((s, k) => s + (k.suma ?? 0n), 0n);

type Liczba = number | bigint;
/** Bit znacznika „podzbiór bez ceny któregoś materiału” (sklepów ≤ 12, więc bit 30 jest wolny). */
const NIEWAZNY = 1 << 30;

/**
 * Przegląd podzbiorów sklepów: dla każdego podzbioru każdy materiał idzie do najtańszego sklepu
 * z podzbioru (remis: wcześniejszy sklep), koszt = Σ wartości + dostawy użytych sklepów.
 * Wygrywa najniższy koszt, potem mniej sklepów, potem mniejsza maska. `T` to `number`, gdy suma
 * mieści się w 2⁵³, inaczej `bigint` (te same operatory działają na obu).
 */
function przegladPodzbiorow(
  ceny: readonly (readonly number[])[],
  wartosci: readonly (readonly Liczba[])[],
  dostawy: readonly Liczba[],
  zero: Liczba,
): number {
  const k = dostawy.length;
  const rozmiar = 1 << k;
  const suma: Liczba[] = new Array<Liczba>(rozmiar).fill(zero);
  const uzyte = new Int32Array(rozmiar);
  const najlepszy = new Int8Array(rozmiar).fill(k); // k — wartownik „brak sklepu”
  const nizszyBit = new Int8Array(rozmiar);
  for (let maska = 1; maska < rozmiar; maska++) nizszyBit[maska] = 31 - Math.clz32(maska & -maska);
  for (let m = 0; m < ceny.length; m++) {
    // Cena `Infinity` — brak ceny; wartownik (indeks k) ma cenę `Infinity` i wartość 0.
    const c = Float64Array.from([...(ceny[m] as readonly number[]), -1], (x) =>
      x < 0 ? Infinity : x,
    );
    const w = [...(wartosci[m] as readonly Liczba[]), zero];
    for (let maska = 1; maska < rozmiar; maska++) {
      // Bez rozgałęzień (gorąca pętla): najlepszy w masce = dotychczasowy w reszcie albo najniższy
      // bit, gdy nie droższy (remis: wcześniejszy sklep).
      const nizszy = nizszyBit[maska] as number;
      let wybor = najlepszy[maska & (maska - 1)] as number;
      wybor += Number((c[nizszy] as number) <= (c[wybor] as number)) * (nizszy - wybor);
      najlepszy[maska] = wybor;
      // Brak ceny w podzbiorze → znacznik NIEWAZNY; inaczej bit użytego sklepu i wartość.
      uzyte[maska] =
        (uzyte[maska] as number) |
        (1 << wybor) |
        (NIEWAZNY * Number((c[wybor] as number) === Infinity));
      suma[maska] = (suma[maska] as number) + (w[wybor] as number);
    }
  }
  const dostawyMaski: Liczba[] = new Array<Liczba>(rozmiar).fill(zero);
  for (let maska = 1; maska < rozmiar; maska++) {
    const nizszy = 31 - Math.clz32(maska & -maska);
    dostawyMaski[maska] =
      (dostawyMaski[maska & (maska - 1)] as number) + (dostawy[nizszy] as number);
  }
  const liczbaBitow = (x: number): number => {
    let n = 0;
    for (let y = x; y > 0; y &= y - 1) n++;
    return n;
  };
  let wygrana = -1;
  let koszt: Liczba = zero;
  for (let maska = 1; maska < rozmiar; maska++) {
    const u = uzyte[maska] as number;
    if (u >= NIEWAZNY) continue;
    const razem = (suma[maska] as number) + (dostawyMaski[u] as number);
    if (wygrana < 0) {
      wygrana = maska;
      koszt = razem;
      continue;
    }
    const wu = uzyte[wygrana] as number;
    if (
      razem < (koszt as number) ||
      (razem === (koszt as number) &&
        (liczbaBitow(u) < liczbaBitow(wu) || (liczbaBitow(u) === liczbaBitow(wu) && u < wu)))
    ) {
      wygrana = maska;
      koszt = razem;
    }
  }
  return wygrana;
}

/**
 * Koszyki z porównania. `jeden-sklep`: koszyk każdego sklepu z ceną (z brakującymi pozycjami);
 * `najtaniej`: dokładny podział na sklepy z kosztem dostawy (przegląd podzbiorów, ≤ 12 sklepów),
 * sklepy z dostawą netto bez stawki są pomijane; `reczny`: sklepy z `purchases[].shopId` (cena
 * także nieaktualna — wybór użytkownika, z plakietką). Pozycje „kupione” są poza koszykami.
 */
export function koszyki(
  wiersze: readonly WierszPorownania[],
  projekt: Pick<Projekt, 'costs'>,
  tryb: TrybKoszyka,
  stawki: StawkiVat,
  opcje?: OpcjeCen,
): WynikKoszykow {
  const sklepy = projekt.costs?.shops ?? [];
  const kupione = wiersze.filter((w) => w.pozycja.kupione).map((w) => w.materialId);
  const doKupienia = wiersze.filter((w) => !w.pozycja.kupione);
  const bezIlosci = doKupienia.filter((w) => w.pozycja.ilosc === null).map((w) => w.materialId);
  const zIloscia = doKupienia.filter((w) => w.pozycja.ilosc !== null);
  const cenaSklepu = (w: WierszPorownania, sklepId: string, dowolna = false) => {
    const c = w.ceny.find((x) => x.sklepId === sklepId);
    return c && (dowolna ? c.bruttoGr !== null : uzyteczna(c, opcje)) ? c : null;
  };
  const wynik: WynikKoszykow = {
    tryb,
    koszyki: [],
    bezCeny: [],
    bezIlosci,
    nieprzypisane: [],
    kupione,
    sumaDoKupieniaGr: null,
    ostrzezenia: [],
  };

  if (tryb === 'jeden-sklep') {
    wynik.bezCeny = zIloscia
      .filter((w) => !sklepy.some((s) => cenaSklepu(w, s.id)))
      .map((w) => w.materialId);
    for (const s of sklepy) {
      const pozycje: PozycjaKoszyka[] = [];
      const brakujace: string[] = [];
      for (const w of zIloscia) {
        const c = cenaSklepu(w, s.id);
        const p = c ? wPozycje(w, c) : null;
        if (p) pozycje.push(p);
        else brakujace.push(w.materialId);
      }
      if (pozycje.length === 0) continue;
      wynik.koszyki.push(
        zloz(s.id, pozycje, dostawa(s, stawki), brakujace, brakujace.length === 0),
      );
    }
    return wynik;
  }

  if (tryb === 'reczny') {
    const wybrane = new Map<string, WierszPorownania[]>();
    for (const w of zIloscia) {
      const id = w.pozycja.sklepId;
      if (id === null || !sklepy.some((s) => s.id === id)) {
        wynik.nieprzypisane.push(w.materialId);
        continue;
      }
      wybrane.set(id, [...(wybrane.get(id) ?? []), w]);
    }
    for (const s of sklepy) {
      const wiersze2 = wybrane.get(s.id);
      if (!wiersze2) continue;
      const pozycje: PozycjaKoszyka[] = [];
      const brakujace: string[] = [];
      for (const w of wiersze2) {
        const c = cenaSklepu(w, s.id, true);
        const p = c ? wPozycje(w, c) : null;
        if (p) pozycje.push(p);
        else brakujace.push(w.materialId);
      }
      wynik.koszyki.push(
        zloz(
          s.id,
          pozycje,
          pozycje.length > 0 ? dostawa(s, stawki) : 0,
          brakujace,
          brakujace.length === 0,
        ),
      );
    }
    wynik.sumaDoKupieniaGr = sumaKoszykow(wynik.koszyki);
    return wynik;
  }

  // najtaniej
  const dostepne = sklepy
    .map((s) => ({ s, dost: dostawa(s, stawki) }))
    .filter((x): x is { s: Sklep; dost: number } => x.dost !== null)
    .filter((x) => zIloscia.some((w) => cenaSklepu(w, x.s.id)));
  if (dostepne.length > MAKS_SKLEPOW_PRZEGLADU) {
    wynik.ostrzezenia.push(`Przegląd obejmuje najwyżej ${MAKS_SKLEPOW_PRZEGLADU} sklepów.`);
    wynik.bezCeny = zIloscia.map((w) => w.materialId);
    return wynik;
  }
  const doPodzialu = zIloscia.filter((w) => dostepne.some((x) => cenaSklepu(w, x.s.id)));
  const poDostepnych = (w: WierszPorownania) =>
    dostepne.map((x) => {
      const c = cenaSklepu(w, x.s.id);
      return c && wPozycje(w, c) ? c : null;
    });
  wynik.bezCeny = zIloscia.filter((w) => !doPodzialu.includes(w)).map((w) => w.materialId);
  if (doPodzialu.length === 0) {
    wynik.sumaDoKupieniaGr = 0n;
    return wynik;
  }
  const ceny = doPodzialu.map(poDostepnych);
  const ceny0 = ceny.map((rzad) => rzad.map((c) => c?.bruttoGr ?? -1));
  // Górne ograniczenie sumy: najdroższa pozycja każdego materiału (dla wyboru `number`/`bigint`).
  let maksimum = 0n;
  for (const rzad of ceny) {
    let wiersz = 0n;
    for (const c of rzad)
      if (c && c.wartoscGr !== null && c.wartoscGr > wiersz) wiersz = c.wartoscGr;
    maksimum += wiersz;
  }
  const sumaDostaw = dostepne.reduce((s, x) => s + BigInt(x.dost), 0n);
  const bezpiecznie = maksimum + sumaDostaw < MAKS_BEZPIECZNA;
  const jakLiczba = (x: bigint): Liczba => (bezpiecznie ? Number(x) : x);
  const wartosci = ceny.map((rzad) => rzad.map((c) => jakLiczba(c?.wartoscGr ?? 0n)));
  const maska = przegladPodzbiorow(
    ceny0,
    wartosci,
    dostepne.map((x) => jakLiczba(BigInt(x.dost))),
    jakLiczba(0n),
  );
  const przydzial = new Map<number, PozycjaKoszyka[]>();
  for (const [i, w] of doPodzialu.entries()) {
    let wybor = -1;
    for (let j = 0; j < dostepne.length; j++) {
      const c = (ceny[i] as (CenaWSklepie | null)[])[j];
      if (!c || (maska & (1 << j)) === 0) continue;
      const poprzednia = wybor < 0 ? null : (ceny[i] as (CenaWSklepie | null)[])[wybor];
      if (!poprzednia || (c.bruttoGr as number) < (poprzednia.bruttoGr as number)) wybor = j;
    }
    const c = (ceny[i] as (CenaWSklepie | null)[])[wybor] as CenaWSklepie;
    przydzial.set(wybor, [...(przydzial.get(wybor) ?? []), wPozycje(w, c) as PozycjaKoszyka]);
  }
  for (const [j, x] of dostepne.entries()) {
    const pozycje = przydzial.get(j);
    if (!pozycje) continue;
    wynik.koszyki.push(zloz(x.s.id, pozycje, x.dost, [], true));
  }
  wynik.sumaDoKupieniaGr = sumaKoszykow(wynik.koszyki);
  return wynik;
}
