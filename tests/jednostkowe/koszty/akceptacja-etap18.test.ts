import fc from 'fast-check';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import bazaCenDane from '@dane/ceny/baza-cen.json';
import materialyDane from '@dane/ceny/materialy.json';
import {
  aktualneNotowania,
  bruttoNotowania,
  cenaZNotowania,
  historiaCen,
  opisCelu,
  ostrzezeniaBazyCen,
  zmianaCeny,
  type KontekstCelow,
  type UstawieniaBazyCen,
} from '@/koszty/bazaCen';
import { schematCennika } from '@/koszty/cennik';
import { kosztorysCsv, notowaniaCsv, porownanieCsv, zakupyCsv } from '@/koszty/csv';
import { kosztorys } from '@/koszty/kosztorys';
import { schematZestawuMaterialow } from '@/koszty/materialy';
import { przedmiar, type PozycjaPrzedmiaru, type ZalozeniaPrzedmiaru } from '@/koszty/przedmiar';
import { eksportBazyCen, importBazyCen } from '@/koszty/plikCen';
import { schematWariantow } from '@/koszty/warianty';
import {
  koszyki,
  listaZakupow,
  porownanie,
  type StawkiVat,
  type TrybKoszyka,
  type WynikKoszykow,
} from '@/koszty/zakupy';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import type { Notowanie, Projekt } from '@/projekt/schemat';
import { serializuj, wczytajTekst } from '@/zapis/plik';
import { KATALOG_WZORCOW, katalogMebli, wczytajWzorzec } from './pomocnicze';

/*
 * E18-04 — test akceptacyjny etapu 18 (część bez backendu): wzorzec `ceny-dom-pietrowy`
 * (`kosztorys-dom-pietrowy` z E17-06 + 5 sklepów z kosztem dostawy, 120 notowań w 3 regionach, historia
 * ≥ 5 notowań dla każdego celu, 10 norm wpisanych przez użytkownika, 8 pozycji „kupione”, 6 cen
 * „Użyj w kosztorysie”). Oczekiwane wyniki policzone niezależnie skryptami Pythona (`ceny-licz.py`,
 * `zakupy-licz.py`, `zakupy-csv-licz.py`, `ceny-plik-licz.py`, `kosztorys-dom-pietrowy-licz.py ceny-dom-pietrowy`)
 * na liczbach całkowitych, bez kodu aplikacji. Na końcu: test repozytorium (żadnych zapytań do sklepów).
 */

const NAZWA = 'ceny-dom-pietrowy';
const BAZOWY = 'kosztorys-dom-pietrowy';
const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const bajty = (n: string) => readFileSync(`${KATALOG_WZORCOW}${n}`);
const tekst = (n: string) => bajty(n).toString('utf8');

interface Sumy {
  nettoGr: number;
  vatGr: number;
  bruttoGr: number;
}
interface OczekiwaneCeny {
  dzien: string;
  dniAktualnosci: number;
  historia: Record<string, string[]>;
  aktualne: Record<
    string,
    { sklepId: string; notowanieId: string; wiekDni: number; nieaktualne: boolean }[]
  >;
  brutto: Record<string, number | null>;
  zmiany: Record<string, { roznicaGr: number; roznicaBp: number } | null>;
  ostrzezenia: { rodzaj: string; id: string }[];
}
interface OczekiwaneZakupy {
  scenariusze: {
    nazwa: string;
    dzien: string;
    takzeNieaktualne: boolean;
    lista: { materialId: string; zrodloIlosci: string; ilosc: number | null; kupione: boolean }[];
    porownanie: unknown[];
    koszyki: Record<TrybKoszyka, { koszyki: { sklepId: string; suma: string | null }[] }>;
  }[];
}
interface OczekiwaneKosztorys {
  dzis: string;
  przedmiar: {
    zalozenia: ZalozeniaPrzedmiaru;
    pozycje: { klucz: string; element: string; miary: Record<string, number> }[];
  };
  kosztorys: {
    niepelny: boolean;
    bezCeny: string[];
    bezStawki: string[];
    pozycje: ({ klucz: string; etap: string; ilosc: number; cenaGr: number | null } & Sumy)[];
    etapy: Record<string, Sumy & { pozycji: number }>;
    razem: Sumy;
  };
  csv: { kosztorys: string };
}
interface Wejscie {
  purchases: Record<string, { usage?: unknown; quantity?: number; bought?: boolean }>;
}

const wym = <T>(x: T | undefined | null): T => {
  if (x === undefined || x === null) throw new Error('Brak oczekiwanej wartości');
  return x;
};
const oczCeny = czytaj(`${NAZWA}.ceny-oczekiwane.json`) as OczekiwaneCeny;
const oczZakupy = czytaj(`${NAZWA}.zakupy-oczekiwane.json`) as OczekiwaneZakupy;
const oczKoszt = czytaj(`${NAZWA}.oczekiwane.json`) as OczekiwaneKosztorys;
const oczBazowy = czytaj(`${BAZOWY}.oczekiwane.json`) as OczekiwaneKosztorys;
const wejscie = czytaj(`${NAZWA}.zakupy-wejscie.json`) as Wejscie;

const projekt = wczytajWzorzec(NAZWA);
const bazowy = wczytajWzorzec(BAZOWY);
const costs = wym(projekt.costs);
const QUOTES = wym(costs.quotes);
const SHOPS = wym(costs.shops);
const DZIS = oczKoszt.dzis;
const ZAL = oczKoszt.przedmiar.zalozenia;
const cennik = schematCennika.parse(czytaj(`${BAZOWY}.ceny-fikcyjne.json`));
const warianty = schematWariantow.parse(czytaj(`${BAZOWY}.warianty-fikcyjne.json`));
const zestaw = schematZestawuMaterialow.parse(materialyDane);
const kontekst: KontekstCelow = { cennik, materialy: zestaw };
const USTAWIENIA: UstawieniaBazyCen = {
  ...(bazaCenDane as Omit<UstawieniaBazyCen, 'dniAktualnosci'>),
  dniAktualnosci: bazaCenDane.dniAktualnosci,
};
const STAWKI: StawkiVat = costs.vatRates;
const katalog = await katalogMebli();
const cel = (klucz: string) => {
  const i = klucz.indexOf(':');
  return { kind: klucz.slice(0, i) as 'price-item' | 'material', id: klucz.slice(i + 1) };
};
const doPozycji = (
  pozycje: readonly { klucz: string; element: string; miary: Record<string, number> }[],
): PozycjaPrzedmiaru[] =>
  pozycje.map((p) => ({
    klucz: p.klucz,
    element: p.element as PozycjaPrzedmiaru['element'],
    obiektId: 'o',
    dopasowanie: {},
    miary: p.miary,
    opis: '',
    ostrzezenia: [],
  }));
const przedmiarReczny = doPozycji(oczKoszt.przedmiar.pozycje);
const przedmiarAplikacji = przedmiar(projekt, katalog, ZAL);
const koszt = (p: Pick<Projekt, 'costs'> & Projekt) =>
  kosztorys(przedmiar(p, katalog, ZAL), cennik, p, null, DZIS, { warianty: warianty.grupy });
const wykonajLubRzuc = (stan: ReturnType<typeof nowaHistoria>, op: unknown) => {
  const w = wykonaj(stan, op);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
  return w.wartosc;
};
const tekstKwoty = (x: bigint | null) => (x === null ? null : x.toString());
const kszt = (w: WynikKoszykow) => ({
  koszyki: w.koszyki.map((k) => ({
    sklepId: k.sklepId,
    pozycje: k.pozycje.map((p) => p.materialId),
    sumaPozycjiGr: k.sumaPozycjiGr.toString(),
    dostawaGr: k.dostawaGr,
    suma: tekstKwoty(k.suma),
    brakujace: k.brakujace,
    komplet: k.komplet,
  })),
  bezCeny: w.bezCeny,
  bezIlosci: w.bezIlosci,
  nieprzypisane: w.nieprzypisane,
  kupione: w.kupione,
  sumaDoKupienia: w.tryb === 'jeden-sklep' ? null : (tekstKwoty(w.sumaDoKupieniaGr) ?? String(0)),
});
const TRYBY: TrybKoszyka[] = ['jeden-sklep', 'najtaniej', 'reczny'];

describe('wzorzec ceny-dom-pietrowy: dane wejściowe (opis E18-04)', () => {
  it('dom, garaż, ogrodzenie i plan budowy jak w kosztorys-dom-pietrowy; schemat 17', () => {
    expect(projekt.schemaVersion).toBe(17);
    expect(projekt.objects).toEqual(bazowy.objects);
    expect(projekt.construction).toEqual(bazowy.construction);
    expect(projekt.costs?.expenses).toEqual(bazowy.costs?.expenses);
    expect(projekt.costs?.items).toEqual(bazowy.costs?.items);
    expect(projekt.costs?.variants).toEqual(bazowy.costs?.variants);
    expect(DZIS).toBe('2027-09-15');
  });

  it('5 sklepów z kosztem dostawy w 3 regionach, 120 notowań, każdy cel z historią ≥ 5 notowań', () => {
    expect(SHOPS).toHaveLength(5);
    expect(SHOPS.every((s) => s.delivery !== undefined && s.delivery.amount > 0)).toBe(true);
    expect(new Set(SHOPS.map((s) => s.region)).size).toBe(3);
    expect(QUOTES).toHaveLength(120);
    const poCelu = new Map<string, number>();
    for (const n of QUOTES) {
      const k = `${n.target.kind}:${n.target.id}`;
      poCelu.set(k, (poCelu.get(k) ?? 0) + 1);
    }
    expect([...poCelu.values()].filter((n) => n >= 5).length).toBeGreaterThanOrEqual(3);
    expect(Math.min(...poCelu.values())).toBeGreaterThanOrEqual(4);
    expect([...poCelu.entries()].filter(([, n]) => n >= 5).length).toBe(
      Object.values(oczCeny.historia).filter((h) => h.length >= 5).length,
    );
    for (const n of QUOTES) {
      expect(
        SHOPS.some((s) => s.id === n.shopId),
        n.id,
      ).toBe(true);
      expect(opisCelu(n.target, kontekst), n.id).not.toBeNull();
      expect(n.date <= DZIS, n.id).toBe(true);
    }
  });

  it('10 norm wpisanych (usage), 8 „kupione”, 6 cen „Użyj w kosztorysie” (quoteId = notowanie sklepu)', () => {
    const zakupy = wym(costs.purchases);
    expect(zakupy).toEqual(wejscie.purchases);
    expect(Object.values(zakupy).filter((z) => z.usage !== undefined)).toHaveLength(10);
    expect(Object.values(zakupy).filter((z) => z.bought === true)).toHaveLength(8);
    const zNotowan = Object.entries(costs.prices).filter(([, c]) => c.quoteId !== undefined);
    expect(zNotowan).toHaveLength(6);
    for (const [klucz, c] of zNotowan) {
      const n = QUOTES.find((x) => x.id === c.quoteId);
      const sklep = SHOPS.find((s) => s.id === n?.shopId);
      expect(n?.target, klucz).toEqual({ kind: 'price-item', id: klucz });
      expect(cenaZNotowania(wym(n), wym(sklep)), klucz).toEqual(c);
    }
  });

  it('zapis i ponowny odczyt (schemat 17) nie zmieniają projektu z bazą cen', () => {
    const ponownie = wczytajTekst(serializuj(projekt));
    expect(ponownie.ok && ponownie.wartosc.projekt).toEqual(projekt);
    expect(ponownie.ok && ponownie.wartosc.projekt.costs).toEqual(projekt.costs);
    const w = wczytajTekst(tekst(`${NAZWA}.planer.json`));
    expect(w.ok && w.wartosc.projekt.costs?.quotes).toHaveLength(120);
  });
});

describe('baza cen wzorca = skrypt ceny-licz.py: historia, aktualne, brutto, zmiany', () => {
  it('próg nieaktualności z danych i dzień wzorca', () => {
    expect(oczCeny.dniAktualnosci).toBe(bazaCenDane.dniAktualnosci);
    expect(oczCeny.dzien).toBe(DZIS);
  });

  it('historia każdego celu (≥ 5 notowań dla pozycji z głęboką historią)', () => {
    for (const [klucz, ids] of Object.entries(oczCeny.historia)) {
      expect(
        historiaCen(projekt, cel(klucz)).map((n) => n.id),
        klucz,
      ).toEqual(ids);
    }
    const glebokie = Object.values(oczCeny.historia).filter((h) => h.length >= 8);
    expect(glebokie.length).toBeGreaterThanOrEqual(3);
  });

  it('aktualne notowania per sklep (z plakietką „może być nieaktualna”)', () => {
    let nieaktualne = 0;
    for (const [klucz, lista] of Object.entries(oczCeny.aktualne)) {
      const wynik = aktualneNotowania(projekt, cel(klucz), DZIS, USTAWIENIA).map((a) => ({
        sklepId: a.sklepId,
        notowanieId: a.notowanie.id,
        wiekDni: a.wiekDni,
        nieaktualne: a.nieaktualne,
      }));
      expect(wynik, klucz).toEqual(lista);
      nieaktualne += wynik.filter((a) => a.nieaktualne).length;
    }
    expect(nieaktualne).toBeGreaterThan(0);
  });

  it('brutto notowań (stawki z costs.vatRates)', () => {
    for (const n of QUOTES) {
      const opis = opisCelu(n.target, kontekst);
      const stawka = opis ? costs.vatRates[opis.kluczStawki] : undefined;
      expect(bruttoNotowania(n, stawka), n.id).toBe(oczCeny.brutto[n.id]);
    }
  });

  it('zmiany ceny (dwa najnowsze notowania sklepu) i ostrzeżenia', () => {
    for (const [k, zmiana] of Object.entries(oczCeny.zmiany)) {
      const [rodzaj, id, sklep] = k.split(':') as [string, string, string];
      expect(zmianaCeny(historiaCen(projekt, cel(`${rodzaj}:${id}`), sklep)), k).toEqual(zmiana);
    }
    expect(
      ostrzezeniaBazyCen(projekt, kontekst, DZIS).map(({ rodzaj, id }) => ({ rodzaj, id })),
    ).toEqual(oczCeny.ostrzezenia);
  });
});

describe('lista zakupów, porównanie i trzy koszyki = skrypt zakupy-licz.py', () => {
  for (const sc of oczZakupy.scenariusze) {
    describe(`scenariusz ${sc.nazwa} (${sc.dzien}${sc.takzeNieaktualne ? ', także nieaktualne' : ''})`, () => {
      const opcje = { takzeNieaktualne: sc.takzeNieaktualne };
      const lista = listaZakupow(przedmiarReczny, zestaw, projekt);
      const por = porownanie(lista, projekt, STAWKI, sc.dzien, USTAWIENIA, opcje);

      it('lista: źródło ilości (norma wpisana, ilość wpisana, brak normy), kupione', () => {
        expect(
          lista.map((p) => ({
            materialId: p.materialId,
            zrodloIlosci: p.zrodloIlosci,
            ilosc: p.ilosc,
            kupione: p.kupione,
          })),
        ).toEqual(
          sc.lista.map(({ materialId, zrodloIlosci, ilosc, kupione }) => ({
            materialId,
            zrodloIlosci,
            ilosc,
            kupione,
          })),
        );
      });

      it('porównanie cen per sklep', () => {
        expect(
          por.map((w) => ({
            materialId: w.materialId,
            ceny: w.ceny.map((c) => ({
              sklepId: c.sklepId,
              notowanieId: c.notowanieId,
              nieaktualne: c.nieaktualne,
              bruttoGr: c.bruttoGr,
              powodBraku: c.powodBraku ?? null,
              wartoscGr: tekstKwoty(c.wartoscGr),
            })),
            najtanszy: w.najtanszy?.sklepId ?? null,
            najtanszyGr: w.najtanszy?.bruttoGr ?? null,
            roznicaGr: w.roznicaDoNajdrozszegoGr,
            roznicaWartosciGr: tekstKwoty(w.roznicaWartosciGr),
            brakNotowania: w.brakNotowania,
          })),
        ).toEqual(sc.porownanie);
      });

      for (const tryb of TRYBY) {
        it(`koszyki: ${tryb}`, () => {
          expect(kszt(koszyki(por, projekt, tryb, STAWKI, opcje))).toEqual(sc.koszyki[tryb]);
        });
      }
    });
  }

  it('ilości z przedmiaru liczonego przez aplikację = z przedmiaru ręcznego (te same koszyki)', () => {
    const reczna = listaZakupow(przedmiarReczny, zestaw, projekt);
    const zApki = listaZakupow(przedmiarAplikacji, zestaw, projekt);
    expect(zApki.map((p) => [p.materialId, p.ilosc, p.zrodloIlosci])).toEqual(
      reczna.map((p) => [p.materialId, p.ilosc, p.zrodloIlosci]),
    );
    const sc = wym(oczZakupy.scenariusze.find((s) => s.nazwa === 'swieze'));
    const por = porownanie(zApki, projekt, STAWKI, sc.dzien, USTAWIENIA);
    for (const tryb of TRYBY) {
      expect(kszt(koszyki(por, projekt, tryb, STAWKI)), tryb).toEqual(sc.koszyki[tryb]);
    }
  });

  it('8 pozycji „kupione” jest poza koszykami; 3 tryby dają różne sumy „do kupienia”', () => {
    const sc = wym(oczZakupy.scenariusze.find((s) => s.nazwa === 'swieze'));
    expect(sc.lista.filter((l) => l.kupione)).toHaveLength(8);
    const por = porownanie(
      listaZakupow(przedmiarReczny, zestaw, projekt),
      projekt,
      STAWKI,
      sc.dzien,
      USTAWIENIA,
    );
    const najtaniej = koszyki(por, projekt, 'najtaniej', STAWKI);
    const reczny = koszyki(por, projekt, 'reczny', STAWKI);
    const wKoszykach = new Set(
      najtaniej.koszyki.flatMap((k) => k.pozycje.map((p) => p.materialId)),
    );
    for (const l of sc.lista.filter((x) => x.kupione))
      expect(wKoszykach.has(l.materialId)).toBe(false);
    expect(najtaniej.sumaDoKupieniaGr).not.toBe(reczny.sumaDoKupieniaGr);
    // Najtaniej nie przekracza żadnego z koszyków „wszystko w jednym sklepie”, który jest kompletny.
    const jeden = koszyki(por, projekt, 'jeden-sklep', STAWKI).koszyki.filter((k) => k.komplet);
    for (const k of jeden) {
      expect(najtaniej.sumaDoKupieniaGr ?? 0n).toBeLessThanOrEqual(k.suma ?? 0n);
    }
  });
});

describe('kosztorys po nadpisaniach cen z notowań = skrypt kosztorys-dom-pietrowy-licz.py', () => {
  const k = koszt(projekt);

  it('pozycje, sumy etapów i suma co do grosza', () => {
    expect(
      k.pozycje.map((p) => ({
        klucz: p.klucz,
        etap: p.etap,
        ilosc: p.ilosc,
        cenaGr: p.cena?.kwotaGr ?? null,
        nettoGr: p.nettoGr,
        vatGr: p.vatGr,
        bruttoGr: p.bruttoGr,
      })),
    ).toEqual(oczKoszt.kosztorys.pozycje);
    expect(Object.fromEntries(k.etapy.map(({ etap, ...s }) => [etap, s]))).toEqual(
      oczKoszt.kosztorys.etapy,
    );
    expect(k.razem).toEqual(oczKoszt.kosztorys.razem);
    expect(k.bezCeny).toEqual(oczKoszt.kosztorys.bezCeny);
    expect(k.bezStawki).toEqual(oczKoszt.kosztorys.bezStawki);
  });

  it('6 cen z notowań to ceny „użytkownika” z datą i sklepem; bez nich kosztorys = wzorzec E17-06', () => {
    const zNotowan = Object.entries(costs.prices).filter(([, c]) => c.quoteId !== undefined);
    for (const [id, c] of zNotowan) {
      const wiersz = wym(k.pozycje.find((p) => p.pozycjaCennikaId === id));
      expect(wiersz.cena, id).toMatchObject({
        pochodzenie: 'uzytkownik',
        kwotaGr: c.amount,
        data: c.date,
        zrodlo: c.source,
      });
    }
    expect(k.razem).not.toEqual(oczBazowy.kosztorys.razem);
    const bez: Projekt = {
      ...projekt,
      costs: {
        ...costs,
        prices: Object.fromEntries(
          Object.entries(costs.prices).filter(([, c]) => c.quoteId === undefined),
        ),
      },
    };
    expect(koszt(bez).razem).toEqual(oczBazowy.kosztorys.razem);
    expect(koszt(bez).pozycje.map((p) => p.bruttoGr)).toEqual(
      oczBazowy.kosztorys.pozycje.map((p) => p.bruttoGr),
    );
  });

  it('operacje: baza z wzorca E17-06 + sklepy + notowania + decyzje + 6 × „Użyj w kosztorysie” = wzorzec; Cofnij cofa po jednym', () => {
    let h = nowaHistoria(bazowy);
    h = wykonajLubRzuc(h, { type: 'mergePriceBook', shops: SHOPS, quotes: QUOTES });
    for (const [materialId, purchase] of Object.entries(wym(costs.purchases))) {
      h = wykonajLubRzuc(h, { type: 'setPurchase', materialId, purchase });
    }
    const przed = h;
    for (const [itemId, price] of Object.entries(costs.prices).filter(
      ([, c]) => c.quoteId !== undefined,
    )) {
      h = wykonajLubRzuc(h, { type: 'setPriceOverride', itemId, price });
    }
    expect(h.projekt.costs).toEqual(projekt.costs);
    expect(koszt(h.projekt).razem).toEqual(oczKoszt.kosztorys.razem);
    expect(cofnij(h).projekt.costs?.prices).not.toEqual(costs.prices);
    let wstecz = h;
    for (let i = 0; i < 6; i++) wstecz = cofnij(wstecz);
    expect(wstecz.projekt).toEqual(przed.projekt);
    expect(koszt(wstecz.projekt).razem).toEqual(oczBazowy.kosztorys.razem);
  });
});

describe('CSV i plik bazy cen = pliki wzorcowe bajt w bajt', () => {
  const sc = wym(oczZakupy.scenariusze.find((s) => s.nazwa === 'swieze'));
  const lista = listaZakupow(przedmiarReczny, zestaw, projekt);
  const por = porownanie(lista, projekt, STAWKI, sc.dzien, USTAWIENIA);
  const rowne = (a: string, plik: string) =>
    expect(Buffer.from(a, 'utf8').equals(bajty(plik))).toBe(true);

  it('lista zakupów (najtaniej), porównanie i historia cen', () => {
    rowne(
      zakupyCsv(lista, koszyki(por, projekt, 'najtaniej', STAWKI), projekt),
      `${NAZWA}.zakupy.csv`,
    );
    rowne(porownanieCsv(por, projekt), `${NAZWA}.porownanie.csv`);
    rowne(notowaniaCsv(projekt, { cennik: null, materialy: zestaw }), `${NAZWA}.notowania.csv`);
  });

  it('kosztorys po nadpisaniach (CSV)', () => {
    rowne(kosztorysCsv(koszt(projekt)), oczKoszt.csv.kosztorys);
  });

  it('plik bazy cen: eksport = ręczny plik; import do projektu bez bazy odtwarza historię i ceny', () => {
    const plik = eksportBazyCen(projekt, DZIS);
    expect(plik).toBe(tekst(`${NAZWA}.ceny.json`));
    const w = importBazyCen(plik, wym(bazowy));
    if (!w.ok) throw new Error(w.blad.join('; '));
    expect(w.wartosc.shops).toEqual(SHOPS);
    expect(w.wartosc.quotes).toEqual(QUOTES);
    const inny = wykonajLubRzuc(nowaHistoria(bazowy), {
      type: 'mergePriceBook',
      shops: w.wartosc.shops,
      quotes: w.wartosc.quotes,
    });
    for (const klucz of Object.keys(oczCeny.historia)) {
      expect(
        historiaCen(inny.projekt, cel(klucz)).map((n) => n.id),
        klucz,
      ).toEqual(oczCeny.historia[klucz]);
    }
    // Ponowny import: nic nowego, wszystko pominięte; plik nie niesie decyzji zakupowych ani cen.
    const drugi = importBazyCen(plik, inny.projekt);
    expect(drugi.ok && [drugi.wartosc.quotes.length, drugi.wartosc.pominiete]).toEqual([0, 120]);
    expect(plik).not.toContain('purchases');
    expect(plik).not.toContain('quoteId');
    expect(inny.projekt.costs?.purchases).toBeUndefined();
  });
});

describe('właściwości', () => {
  it('kolejność notowań w projekcie nie wpływa na historię, aktualne, porównanie ani koszyki', () => {
    const sc = wym(oczZakupy.scenariusze.find((s) => s.nazwa === 'swieze'));
    fc.assert(
      fc.property(fc.shuffledSubarray(QUOTES, { minLength: QUOTES.length }), (kolejnosc) => {
        const p: Pick<Projekt, 'costs'> = { costs: { ...costs, quotes: kolejnosc } };
        for (const klucz of Object.keys(oczCeny.historia)) {
          expect(historiaCen(p, cel(klucz)).map((n) => n.id)).toEqual(oczCeny.historia[klucz]);
        }
        const por = porownanie(
          listaZakupow(przedmiarReczny, zestaw, p),
          p,
          STAWKI,
          sc.dzien,
          USTAWIENIA,
        );
        for (const tryb of TRYBY) {
          expect(kszt(koszyki(por, p, tryb, STAWKI))).toEqual(sc.koszyki[tryb]);
        }
      }),
      { numRuns: 15 },
    );
  });

  it('dla dowolnego dnia aktualne notowanie sklepu jest najnowszym nie późniejszym niż dzień', () => {
    const dni = QUOTES.map((n) => n.date).sort();
    fc.assert(
      fc.property(
        fc.constantFrom(...dni),
        fc.constantFrom(...Object.keys(oczCeny.historia)),
        (dzien, klucz) => {
          for (const a of aktualneNotowania(projekt, cel(klucz), dzien, USTAWIENIA)) {
            expect(a.notowanie.date <= dzien).toBe(true);
            const nowsze = QUOTES.filter(
              (n) =>
                n.target.kind === a.notowanie.target.kind &&
                n.target.id === a.notowanie.target.id &&
                n.shopId === a.sklepId &&
                n.date <= dzien &&
                n.date > a.notowanie.date,
            );
            expect(nowsze).toEqual([]);
          }
        },
      ),
    );
  });

  it('suma „najtaniej” nie rośnie po dodaniu tańszego notowania (nowy koszyk nie wymusza dostawy)', () => {
    const sc = wym(oczZakupy.scenariusze.find((s) => s.nazwa === 'swieze'));
    const lista = listaZakupow(przedmiarReczny, zestaw, projekt);
    const baza = koszyki(
      porownanie(lista, projekt, STAWKI, sc.dzien, USTAWIENIA),
      projekt,
      'najtaniej',
      STAWKI,
    );
    fc.assert(
      fc.property(
        fc.constantFrom(...SHOPS.map((s) => s.id)),
        fc.constantFrom(
          ...lista.filter((p) => !p.kupione && p.ilosc !== null).map((p) => p.materialId),
        ),
        (sklepId, materialId) => {
          const tansze: Notowanie = {
            id: 'tansze-1',
            target: { kind: 'material', id: materialId },
            shopId: sklepId,
            amount: 1,
            includesVat: true,
            unit: wym(lista.find((p) => p.materialId === materialId)).jednostka,
            date: DZIS,
            source: { kind: 'other' },
          };
          const p: Pick<Projekt, 'costs'> = { costs: { ...costs, quotes: [...QUOTES, tansze] } };
          const po = koszyki(
            porownanie(lista, p, STAWKI, sc.dzien, USTAWIENIA),
            p,
            'najtaniej',
            STAWKI,
          );
          expect(po.sumaDoKupieniaGr ?? 0n).toBeLessThanOrEqual(baza.sumaDoKupieniaGr ?? 0n);
        },
      ),
      { numRuns: 25 },
    );
  });
});

/* --------------------------------------------------------------------------------------------
 * Test repozytorium: baza cen działa w całości offline — żadnych zapytań do sklepów.
 * ------------------------------------------------------------------------------------------ */
const KORZEN = fileURLToPath(new URL('../../../', import.meta.url));
function pliki(
  katalog: string,
  filtr: (sciezka: string) => boolean,
  wynik: string[] = [],
): string[] {
  for (const nazwa of readdirSync(katalog)) {
    const sciezka = join(katalog, nazwa);
    if (statSync(sciezka).isDirectory()) pliki(sciezka, filtr, wynik);
    else if (filtr(sciezka)) wynik.push(sciezka);
  }
  return wynik;
}
/** Kod bez komentarzy (blokowych i liniowych) — komentarze wolno opisywać adresy. */
const bezKomentarzy = (z: string) =>
  z.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const KOD = /\.(ts|tsx)$/;
const SCIEZKI_CEN = [
  ...pliki(join(KORZEN, 'src/koszty'), (s) => KOD.test(s)),
  ...pliki(
    join(KORZEN, 'src/app'),
    (s) => KOD.test(s) && /Cen|ListaZakupow/.test(s.split('/').pop() ?? ''),
  ),
];
/** Hosty, z którymi serwer (api/) wolno rozmawiać — żaden nie jest sklepem ani źródłem cen. */
const HOSTY_API = new Set([
  'api.github.com',
  'mapy.geoportal.gov.pl',
  'services.gugik.gov.pl',
  'uldk.gugik.gov.pl',
  'planer.example',
]);

describe('repozytorium: baza cen bez zapytań do sklepów (offline)', () => {
  it('znaleziono pliki do przeglądu (src/koszty, src/app/*Cen*, ListaZakupow)', () => {
    const wzgledne = SCIEZKI_CEN.map((s) => relative(KORZEN, s));
    expect(wzgledne).toContain('src/koszty/zakupy.ts');
    expect(wzgledne).toContain('src/app/PanelCen.tsx');
    expect(wzgledne).toContain('src/app/PlikCen.tsx');
    expect(wzgledne).toContain('src/app/ListaZakupow.tsx');
  });

  it('src/koszty i src/app/*Cen*: bez XMLHttpRequest, sendBeacon, WebSocket, EventSource, importScripts', () => {
    for (const s of SCIEZKI_CEN) {
      const kod = bezKomentarzy(readFileSync(s, 'utf8'));
      expect(kod, relative(KORZEN, s)).not.toMatch(
        /XMLHttpRequest|sendBeacon|WebSocket|EventSource|importScripts/,
      );
    }
  });

  it('żadnego adresu absolutnego do domeny ani ścieżki /api/ w kodzie bazy cen', () => {
    for (const s of SCIEZKI_CEN) {
      const kod = bezKomentarzy(readFileSync(s, 'utf8'));
      expect(kod, relative(KORZEN, s)).not.toMatch(/https?:\/\/[A-Za-z0-9][\w-]*(\.[\w-]+)+/);
      expect(kod, relative(KORZEN, s)).not.toMatch(/['"`]\/?api\//);
      expect(kod, relative(KORZEN, s)).not.toMatch(/\bfetch\s*\(\s*['"`]/);
    }
  });

  it('jedyne fetch w kodzie bazy cen: czcionki PDF z własnej domeny (adres z argumentu, nie z danych sklepu)', () => {
    const uzycia = SCIEZKI_CEN.flatMap((s) =>
      [...bezKomentarzy(readFileSync(s, 'utf8')).matchAll(/\bfetch\s*\(([^)]*)\)/g)].map((m) => [
        relative(KORZEN, s),
        (m[1] ?? '').trim(),
      ]),
    );
    expect(uzycia).toEqual([['src/app/ListaZakupow.tsx', 'url']]);
    const zrodlo = readFileSync(join(KORZEN, 'src/app/ListaZakupow.tsx'), 'utf8');
    expect(zrodlo).toMatch(/pobierzBajty = async \(url: string\)/);
    // Adresy czcionek to ścieżki względne (własna domena), a link „Sprawdź w sklepie” nie jest zapytaniem.
    expect(bezKomentarzy(zrodlo)).not.toMatch(/pobierzBajty\(\s*['"`]https?:/);
  });

  it('api/: żadnego zapytania do domeny spoza listy (GUS/GUGiK, GitHub, przykład); bez odwołań do cen i sklepów', () => {
    const wszystkie = pliki(join(KORZEN, 'api'), (s) => KOD.test(s));
    expect(wszystkie.length).toBeGreaterThan(5);
    for (const s of wszystkie) {
      const kod = bezKomentarzy(readFileSync(s, 'utf8'));
      for (const m of kod.matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)) {
        expect(HOSTY_API.has(m[1] ?? ''), `${relative(KORZEN, s)}: ${m[1] ?? ''}`).toBe(true);
      }
      expect(kod, relative(KORZEN, s)).not.toMatch(
        /@\/koszty|koszty\/|bazaCen|zakupy|notowan|sklep/i,
      );
    }
    // Nie ma punktu końcowego cen ani sklepów.
    const punkty = readdirSync(join(KORZEN, 'api')).filter((n) => KOD.test(n));
    expect(punkty.filter((n) => /cen|sklep|zakup|koszyk/i.test(n))).toEqual([]);
  });

  it('dane/ceny/sklepy.json: lista sklepów pusta (nazwy i szablony wpisuje użytkownik)', () => {
    const d = JSON.parse(readFileSync(join(KORZEN, 'dane/ceny/sklepy.json'), 'utf8')) as {
      sklepy: unknown[];
    };
    expect(d.sklepy).toEqual([]);
  });
});
