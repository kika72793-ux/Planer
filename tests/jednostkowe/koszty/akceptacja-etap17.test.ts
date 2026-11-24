import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harmonogram } from '@/budowa/harmonogram';
import { operacjeStatusuKroku } from '@/budowa/operacje';
import { wczytajProces, type Proces } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import { bledyCennika, schematCennika } from '@/koszty/cennik';
import { budzetCsv, kosztorysCsv, wydatkiCsv } from '@/koszty/csv';
import { kosztorys, type Kosztorys } from '@/koszty/kosztorys';
import { przedmiar, type ZalozeniaPrzedmiaru } from '@/koszty/przedmiar';
import { bledyWariantow, porownajWarianty, schematWariantow } from '@/koszty/warianty';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import type { Projekt } from '@/projekt/schemat';
import { stronyKosztorysu } from '@/widok2d/kosztorysPdf';
import { serializuj, wczytajTekst } from '@/zapis/plik';
import { KATALOG_WZORCOW, katalogMebli, wczytajWzorzec } from './pomocnicze';

/*
 * E17-06 — test akceptacyjny etapu 17: wzorzec `kosztorys-dom-pietrowy` (dom piętrowy z meblami, garaż,
 * ogrodzenie, plan budowy z E16-05 na 2027-09-15, cennik fikcyjny, 5 nadpisań cen, 3 pozycje własne,
 * 2 wybrane warianty, budżet 4 etapów, 15 wydatków — 2 ze skanami). Oczekiwane wyniki (przedmiar →
 * kosztorys → budżet → warianty → CSV) policzone niezależnie skryptem
 * `tests/wzorcowe/kosztorys-dom-pietrowy-licz.py` (arytmetyka całkowita, bez kodu aplikacji).
 */

const NAZWA = 'kosztorys-dom-pietrowy';
const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const bajty = (n: string) => readFileSync(`${KATALOG_WZORCOW}${n}`);

interface Sumy {
  nettoGr: number;
  vatGr: number;
  bruttoGr: number;
}
interface OczekiwanyEtapBudzetu {
  etap: string;
  planGr: number | null;
  planZrodlo: 'reczny' | 'kosztorys' | null;
  wydatkiGr: number;
  wydatkow: number;
  zwrotow: number;
  odchylenieGr: number | null;
  odchylenieBp: number | null;
  zakonczony: boolean | null;
  niepelny: boolean;
}
interface Oszczednosc {
  etap: string;
  planGr: number;
  wydatkiGr: number;
  oszczednoscGr: number;
}
interface Oczekiwane {
  dzis: string;
  przedmiar: {
    zalozenia: ZalozeniaPrzedmiaru;
    pozycje: { klucz: string; element: string; miary: Record<string, number>; rachunek: string }[];
  };
  kosztorys: {
    niepelny: boolean;
    bezCeny: string[];
    bezStawki: string[];
    pozycje: ({ klucz: string; etap: string; ilosc: number; cenaGr: number | null } & Sumy)[];
    etapy: Record<string, Sumy & { pozycji: number }>;
    razem: Sumy;
  };
  warianty: {
    grupaId: string;
    element: string;
    wybranyWProjekcie: boolean;
    warianty: {
      wariantId: string;
      bruttoGr: number | null;
      nettoGr: number | null;
      bezCeny: number;
      wybrany: boolean;
      roznicaDoWybranegoGr: number | null;
      sumaKosztorysuBruttoGr?: number;
    }[];
  }[];
  budzet: {
    etapy: OczekiwanyEtapBudzetu[];
    razem: {
      planGr: number;
      wydatkiGr: number;
      odchylenieGr: number;
      odchylenieBp: number;
      niepelny: boolean;
    };
    oszczednosci: Oszczednosc[];
    ostrzezenia: Record<string, string[] | number>;
    poZakonczeniuEtapu: { krok: string; etap: string; oszczednosci: Oszczednosc[] };
  };
  sciezkaE2e: Record<
    'poUtworzeniu' | 'poRegionie' | 'poStawkach' | 'poCenieDrzwi' | 'poCenieFurtki' | 'poWariancie',
    { razem: Sumy; bezCeny: number; bezStawki: number; pozycji: number }
  >;
  csv: { kosztorys: string; wydatki: string; budzet: string };
}

const oczek = czytaj(`${NAZWA}.oczekiwane.json`) as Oczekiwane;
const projekt = wczytajWzorzec(NAZWA);
const cennik = schematCennika.parse(czytaj(`${NAZWA}.ceny-fikcyjne.json`));
const warianty = schematWariantow.parse(czytaj(`${NAZWA}.warianty-fikcyjne.json`));
const ZAL = oczek.przedmiar.zalozenia;
const DZIS = oczek.dzis;
const katalog = await katalogMebli();
const proces: Proces = await (async () => {
  const w = await wczytajProces(async () =>
    JSON.parse(readFileSync(new URL('../../../dane/budowa/proces.json', import.meta.url), 'utf8')),
  );
  if (!w.ok) throw new Error(w.blad.join());
  return w.wartosc;
})();

const koszt = (p: Projekt): Kosztorys =>
  kosztorys(przedmiar(p, katalog, ZAL), cennik, p, null, DZIS, { warianty: warianty.grupy });
const stanBudzetu = (p: Projekt) => budzet(koszt(p), p, proces, harmonogram(proces, p, DZIS));
const costs = (p: Projekt) => {
  if (!p.costs) throw new Error('Wzorzec bez kosztorysu');
  return p.costs;
};
const wykonajLubRzuc = (stan: ReturnType<typeof nowaHistoria>, op: unknown) => {
  const w = wykonaj(stan, op);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
  return w.wartosc;
};

const wynikPrzedmiaru = przedmiar(projekt, katalog, ZAL);
const k = koszt(projekt);
const b = stanBudzetu(projekt);

describe('wzorzec kosztorys-dom-pietrowy: dane wejściowe (opis E17-06)', () => {
  it('dom piętrowy z meblami, garaż, ogrodzenie, plan budowy z E16-05', () => {
    const dom = projekt.objects.find((o) => o.type === 'house');
    const kondygnacje = dom && 'floors' in dom ? (dom.floors ?? []) : [];
    expect(kondygnacje).toHaveLength(2);
    expect(kondygnacje.flatMap((f) => f.furniture)).toHaveLength(5);
    expect(projekt.objects.filter((o) => o.type === 'garage')).toHaveLength(1);
    expect(projekt.objects.filter((o) => o.type === 'fence')).toHaveLength(1);
    const wzorzecBudowy = wczytajWzorzec('budowa-dom-pietrowy');
    expect(projekt.construction).toEqual(wzorzecBudowy.construction);
    expect(DZIS).toBe('2027-09-15');
  });

  it('cennik fikcyjny, 5 nadpisań cen, 3 pozycje własne, 2 wybrane warianty, budżet 4 etapów, 15 wydatków (2 ze skanem)', () => {
    const c = costs(projekt);
    expect(c.priceSetId).toBe(cennik.id);
    expect(cennik.nazwa).toContain('FIKCYJNY');
    expect(Object.keys(c.prices)).toHaveLength(5);
    expect(c.items).toHaveLength(3);
    expect(Object.keys(c.variants)).toHaveLength(2);
    expect(Object.keys(c.budget)).toHaveLength(4);
    expect(c.expenses).toHaveLength(15);
    expect(c.expenses.filter((w) => w.photos.length > 0)).toHaveLength(2);
    // Każde nadpisanie dotyczy pozycji cennika, każdy wybór — grupy i wariantu z danych.
    for (const id of Object.keys(c.prices)) {
      expect(
        cennik.pozycje.some((p) => p.id === id),
        id,
      ).toBe(true);
    }
    for (const [g, w] of Object.entries(c.variants)) {
      expect(
        warianty.grupy.find((x) => x.id === g)?.warianty.some((x) => x.id === w),
        g,
      ).toBe(true);
    }
    expect(k.ostrzezenia).toEqual([]);
  });

  it('cennik i warianty fikcyjne przechodzą kontrolę danych aplikacji (inaczej panel by ich nie wczytał)', () => {
    const etapy = proces.etapy.filter((e) => e.wycofany !== true).map((e) => e.id);
    expect(bledyCennika(cennik, etapy)).toEqual([]);
    expect(bledyWariantow(warianty, cennik)).toEqual([]);
    expect(warianty.grupy).toHaveLength(3);
  });

  it('zapis i ponowny odczyt nie zmieniają projektu (także costs)', () => {
    const ponownie = wczytajTekst(serializuj(projekt));
    expect(ponownie.ok && ponownie.wartosc.projekt).toEqual(projekt);
    expect(ponownie.ok && ponownie.wartosc.projekt.costs).toEqual(projekt.costs);
  });
});

describe('wzorzec kosztorys-dom-pietrowy: przedmiar = ręczne wyliczenie', () => {
  it('te same pozycje w tej samej kolejności (dom, garaż, ogrodzenie, ściany działowe)', () => {
    expect(wynikPrzedmiaru.map((p) => [p.klucz, p.element])).toEqual(
      oczek.przedmiar.pozycje.map((p) => [p.klucz, p.element]),
    );
  });

  it.each(oczek.przedmiar.pozycje.map((p) => [p.klucz, p] as const))('%s', (klucz, o) => {
    expect(wynikPrzedmiaru.find((p) => p.klucz === klucz)?.miary, o.rachunek).toEqual(o.miary);
  });

  it('każda ilość jest bezpieczną liczbą całkowitą ≥ 0; meble z katalogu bez ostrzeżeń', () => {
    for (const p of wynikPrzedmiaru) {
      for (const [miara, v] of Object.entries(p.miary)) {
        expect(Number.isSafeInteger(v) && v >= 0, `${p.klucz} ${miara}`).toBe(true);
      }
    }
    expect(wynikPrzedmiaru.flatMap((p) => p.ostrzezenia)).toEqual([]);
  });
});

describe('wzorzec kosztorys-dom-pietrowy: kosztorys co do grosza', () => {
  it('pozycje: klucz, etap, ilość, cena jednostkowa, netto, VAT, brutto — w kolejności wzorca', () => {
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
    ).toEqual(oczek.kosztorys.pozycje);
  });

  it('sumy etapów, suma netto/VAT/brutto, „niepełny” z listą pozycji bez ceny i bez stawki', () => {
    expect(Object.fromEntries(k.etapy.map(({ etap, ...s }) => [etap, s]))).toEqual(
      oczek.kosztorys.etapy,
    );
    expect(k.razem).toEqual(oczek.kosztorys.razem);
    expect(k.niepelny).toBe(oczek.kosztorys.niepelny);
    expect(k.bezCeny).toEqual(oczek.kosztorys.bezCeny);
    expect(k.bezStawki).toEqual(oczek.kosztorys.bezStawki);
    expect(k.razem.nettoGr + k.razem.vatGr).toBe(k.razem.bruttoGr);
  });

  it('ceny z datą i źródłem albo „brak ceny” (0 gr, nie zgadywana)', () => {
    const zPrzedmiaru = k.pozycje.filter((p) => p.zrodlo === 'przedmiar');
    expect(zPrzedmiaru.length).toBeGreaterThan(50);
    for (const p of zPrzedmiaru) {
      if (p.cena === null) {
        expect([p.nettoGr, p.vatGr, p.bruttoGr], p.klucz).toEqual([0, 0, 0]);
        expect(p.ostrzezenia.join(), p.klucz).toContain('Brak ceny');
      } else {
        expect(p.cena.data, p.klucz).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        if (p.cena.pochodzenie !== 'uzytkownik') expect(p.cena.zrodlo, p.klucz).toBeTruthy();
      }
    }
    const cena = (id: string) => k.pozycje.find((p) => p.pozycjaCennikaId === id)?.cena;
    // Nadpisanie użytkownika wygrywa z cennikiem; cena regionu (najnowsza) z ceną „PL”.
    expect(cena('okna-material')).toMatchObject({
      pochodzenie: 'uzytkownik',
      kwotaGr: 85000,
      data: '2027-08-01',
      zrodlo: 'oferta (fikcyjna)',
    });
    expect(cena('okna-robocizna')).toMatchObject({
      pochodzenie: 'cennik-region',
      kwotaGr: 16660,
      data: '2026-05-01',
    });
    expect(cena('dach-robocizna')).toMatchObject({ pochodzenie: 'cennik-pl', data: '2026-01-01' });
    expect(cena('furtka-komplet')).toBeNull();
    const uzytkownika = new Set(
      k.pozycje.flatMap((p) =>
        p.cena?.pochodzenie === 'uzytkownik' && p.pozycjaCennikaId ? [p.pozycjaCennikaId] : [],
      ),
    );
    expect([...uzytkownika].sort()).toEqual(Object.keys(costs(projekt).prices).sort());
  });

  it('wybrane warianty: ściany bez materiału, dach z blachy; grupa bez wyboru — wariant domyślny', () => {
    const ids = new Set(k.pozycje.map((p) => p.pozycjaCennikaId));
    expect(ids.has('sciany-zewnetrzne-material')).toBe(false);
    expect(ids.has('sciany-zewnetrzne-robocizna')).toBe(true);
    expect(ids.has('dach-material')).toBe(false);
    expect(ids.has('dach-material-blacha')).toBe(true);
    expect(ids.has('okna-material')).toBe(true);
    expect(ids.has('okna-material-trzyszybowe')).toBe(false);
  });

  it('garaż i ogrodzenie są w kosztorysie (fundament, ściany, dach, brama, ogrodzenie)', () => {
    const klucze = k.pozycje.map((p) => p.klucz);
    for (const kl of [
      'garaz-1/fundament|fundament-komplet',
      'garaz-1/sciany-zewnetrzne|sciany-zewnetrzne-robocizna',
      'garaz-1/dach|dach-material-blacha',
      'ogrodzenie-1/ogrodzenie|ogrodzenie-material',
      'ogrodzenie-1/brama-furtka/gate|brama-komplet',
      'ogrodzenie-1/brama-furtka/wicket|furtka-komplet',
    ]) {
      expect(klucze, kl).toContain(kl);
    }
  });
});

describe('wzorzec kosztorys-dom-pietrowy: budżet vs wydatki na 2027-09-15', () => {
  it('tabela etapów = ręczny plik, co do grosza i punktu bazowego', () => {
    expect(
      b.etapy.map((e) => ({
        etap: e.etap,
        planGr: e.plan?.kwotaGr ?? null,
        planZrodlo: e.plan?.zrodlo ?? null,
        wydatkiGr: e.wydatkiGr,
        wydatkow: e.wydatkow,
        zwrotow: e.zwrotow,
        odchylenieGr: e.odchylenieGr,
        odchylenieBp: e.odchylenieBp,
        zakonczony: e.zakonczony,
        niepelny: e.niepelny,
      })),
    ).toEqual(oczek.budzet.etapy);
  });

  it('razem; żaden etap niezakończony → „Gdzie zaoszczędziłem” puste', () => {
    expect(b.razem).toEqual(oczek.budzet.razem);
    expect(b.oszczednosci).toEqual(oczek.budzet.oszczednosci);
    expect(oczek.budzet.oszczednosci).toEqual([]);
  });

  it('plan ręczny 4 etapów, pozostałe z kosztorysu; wydatki = plan → odchylenie 0', () => {
    expect(b.etapy.filter((e) => e.plan?.zrodlo === 'reczny').map((e) => e.etap)).toEqual(
      Object.keys(costs(projekt).budget),
    );
    const zag = b.etapy.find((e) => e.etap === 'zagospodarowanie');
    expect([zag?.odchylenieGr, zag?.odchylenieBp]).toEqual([0, 0]);
    for (const e of b.etapy.filter((x) => x.plan?.zrodlo === 'kosztorys')) {
      expect(e.plan?.kwotaGr, e.etap).toBe(oczek.kosztorys.etapy[e.etap]?.bruttoGr);
    }
  });

  it('ostrzeżenia: każdy rodzaj dotyczy oczekiwanych wydatków i żadnych innych', () => {
    const rodzaje = new Set(b.ostrzezenia.map((o) => o.rodzaj));
    expect([...rodzaje].sort()).toEqual(Object.keys(oczek.budzet.ostrzezenia).sort());
    for (const [rodzaj, ids] of Object.entries(oczek.budzet.ostrzezenia)) {
      const tego = b.ostrzezenia.filter((o) => o.rodzaj === rodzaj);
      if (typeof ids === 'number') {
        expect(tego).toHaveLength(1);
        expect(tego[0]?.komunikat).toMatch(new RegExp(`^${ids} wydatków`));
      } else
        expect(
          tego.map((o) => o.wydatekId),
          rodzaj,
        ).toEqual(ids);
    }
  });

  it('ostatni krok etapu zrobiony (operacja) → etap w „Gdzie zaoszczędziłem”; cofnij przywraca', () => {
    const { krok, etap, oszczednosci } = oczek.budzet.poZakonczeniuEtapu;
    expect(projekt.construction?.steps[krok]?.status).not.toBe('done');
    // Status zmieniamy tak jak panel planu budowy (krok listy kontrolnej: `checklist` + krok w jednej operacji).
    const op = operacjeStatusuKroku(proces, projekt, krok, 'done', DZIS);
    if (!op.ok) throw new Error(op.blad);
    const po = wykonajLubRzuc(nowaHistoria(projekt), op.wartosc);
    const b2 = stanBudzetu(po.projekt);
    expect(b2.etapy.find((e) => e.etap === etap)?.zakonczony).toBe(true);
    expect(b2.oszczednosci).toEqual(oszczednosci);
    expect(oszczednosci).toHaveLength(1);
    expect(b2.razem).toEqual(oczek.budzet.razem);
    expect(cofnij(po).projekt).toEqual(projekt);
  });

  it('suma etapów = razem (plan i wydatki)', () => {
    expect(b.etapy.reduce((s, e) => s + e.wydatkiGr, 0)).toBe(b.razem.wydatkiGr);
    expect(b.etapy.reduce((s, e) => s + (e.plan?.kwotaGr ?? 0), 0)).toBe(b.razem.planGr);
  });
});

describe('wzorzec kosztorys-dom-pietrowy: porównanie wariantów', () => {
  it.each(oczek.warianty.map((g) => [g.grupaId, g] as const))(
    '%s: koszt dla tego domu i różnica do wybranego = ręczny plik',
    (grupaId, o) => {
      const grupa = warianty.grupy.find((g) => g.id === grupaId);
      if (!grupa) throw new Error(grupaId);
      const wynik = porownajWarianty(
        grupa,
        wynikPrzedmiaru,
        cennik,
        projekt,
        null,
        DZIS,
        warianty.grupy,
      );
      expect(
        wynik.map((w) => ({
          wariantId: w.wariantId,
          bruttoGr: w.bruttoGr,
          nettoGr: w.nettoGr,
          bezCeny: w.bezCeny,
          wybrany: w.wybrany,
          roznicaDoWybranegoGr: w.roznicaDoWybranegoGr,
        })),
      ).toEqual(o.warianty.map(({ sumaKosztorysuBruttoGr: _s, ...reszta }) => reszta));
      expect(wynik.filter((w) => w.wybrany)).toHaveLength(1);
    },
  );

  it('wariant bez ceny ma koszt „brak ceny” (null), nie 0', () => {
    const okna = oczek.warianty.find((g) => g.grupaId === 'g-okna');
    const bezCeny = okna?.warianty.find((w) => w.wariantId === 'w-okna-trzyszybowe');
    expect(bezCeny).toMatchObject({ bruttoGr: null, roznicaDoWybranegoGr: null });
    expect(bezCeny?.bezCeny).toBeGreaterThan(0);
  });

  const wybory = oczek.warianty.flatMap((g) =>
    g.warianty.flatMap((w) =>
      w.sumaKosztorysuBruttoGr === undefined
        ? []
        : [[g.grupaId, w.wariantId, w.sumaKosztorysuBruttoGr, w.roznicaDoWybranegoGr] as const],
    ),
  );
  it.each(wybory)(
    'setCostVariant %s → %s: suma kosztorysu = %i gr (różnica z tabeli), cofnij przywraca',
    (groupId, variantId, suma, roznica) => {
      const po = wykonajLubRzuc(nowaHistoria(projekt), {
        type: 'setCostVariant',
        groupId,
        variantId,
      });
      const k2 = koszt(po.projekt);
      expect(k2.razem.bruttoGr).toBe(suma);
      expect(k2.razem.bruttoGr - k.razem.bruttoGr).toBe(roznica);
      const wrocone = cofnij(po).projekt;
      expect(wrocone).toEqual(projekt);
      expect(koszt(wrocone).razem).toEqual(oczek.kosztorys.razem);
    },
  );

  it('setCostVariant(null) wraca do wariantu domyślnego z danych', () => {
    const sciany = oczek.warianty.find((g) => g.grupaId === 'g-sciany');
    const domyslny = sciany?.warianty.find((w) => w.wariantId === 'w-material-i-robocizna');
    const po = wykonajLubRzuc(nowaHistoria(projekt), {
      type: 'setCostVariant',
      groupId: 'g-sciany',
      variantId: null,
    });
    expect(koszt(po.projekt).razem.bruttoGr).toBe(domyslny?.sumaKosztorysuBruttoGr);
  });
});

describe('ścieżka „od zera” (te same kroki co w e2e): operacje → sumy z ręcznego wyliczenia', () => {
  it('utwórz kosztorys → region → stawki → ceny → wariant; cofanie wraca przez te same sumy', () => {
    const { costs: _c, ...bezKosztorysu } = projekt;
    const s = oczek.sciezkaE2e;
    const cena = (itemId: string, amount: number) => ({
      type: 'setPriceOverride',
      itemId,
      price: { amount, includesVat: false, date: DZIS },
    });
    const kroki: [keyof typeof s, unknown][] = [
      ['poUtworzeniu', { type: 'setCostPlan', plan: { priceSetId: cennik.id, region: 'PL' } }],
      ['poRegionie', { type: 'setCostPlan', plan: { priceSetId: cennik.id, region: '14' } }],
      [
        'poStawkach',
        {
          type: 'batch',
          ops: Object.entries(costs(projekt).vatRates).map(([key, rate]) => ({
            type: 'setVatRate',
            key,
            rate,
          })),
        },
      ],
      ['poCenieDrzwi', cena('drzwi-zewnetrzne-material', 123456)],
      ['poCenieFurtki', cena('furtka-komplet', 95000)],
      ['poWariancie', { type: 'setCostVariant', groupId: 'g-dach', variantId: 'w-blacha' }],
    ];
    const stan = (p: Projekt) => {
      const x = koszt(p);
      return {
        razem: x.razem,
        bezCeny: x.bezCeny.length,
        bezStawki: x.bezStawki.length,
        pozycji: x.pozycje.length,
      };
    };
    let historia = nowaHistoria(bezKosztorysu as Projekt);
    for (const [nazwa, op] of kroki) {
      historia = wykonajLubRzuc(historia, op);
      expect(stan(historia.projekt), nazwa).toMatchObject(stan_(s[nazwa]));
    }
    expect(koszt(historia.projekt).niepelny).toBe(false);
    for (const [nazwa] of kroki.slice(0, -1).reverse()) {
      historia = cofnij(historia);
      expect(stan(historia.projekt), `cofnij → ${nazwa}`).toMatchObject(stan_(s[nazwa]));
    }
    expect(cofnij(historia).projekt).toEqual(bezKosztorysu);
  });
});

function stan_(o: { razem: Sumy; bezCeny: number; bezStawki: number; pozycji: number }) {
  return { razem: o.razem, bezCeny: o.bezCeny, bezStawki: o.bezStawki, pozycji: o.pozycji };
}

/** Prosty parser RFC 4180 (separator `;`, CRLF) — niezależny od `csv.ts`. */
function parsujCsv(tekst: string): string[][] {
  const wiersze: string[][] = [];
  let wiersz: string[] = [];
  let pole = '';
  let wCudzyslowie = false;
  const t = tekst.replace(/^\ufeff/, '');
  for (let i = 0; i < t.length; i++) {
    const z = t[i];
    if (wCudzyslowie) {
      if (z === '"' && t[i + 1] === '"') {
        pole += '"';
        i++;
      } else if (z === '"') wCudzyslowie = false;
      else pole += z;
    } else if (z === '"') wCudzyslowie = true;
    else if (z === ';') {
      wiersz.push(pole);
      pole = '';
    } else if (z === '\r' && t[i + 1] === '\n') {
      wiersz.push(pole);
      wiersze.push(wiersz);
      wiersz = [];
      pole = '';
      i++;
    } else pole += z;
  }
  return wiersze;
}
const grosze = (t: string) => {
  const [c = '', u = ''] = t.split(',');
  return (c.startsWith('-') ? -1 : 1) * (Math.abs(Number(c)) * 100 + Number(u.padEnd(2, '0')));
};

describe('wzorzec kosztorys-dom-pietrowy: CSV = ręczne pliki bajt w bajt', () => {
  it('kosztorys', () => {
    expect(kosztorysCsv(k)).toBe(bajty(oczek.csv.kosztorys).toString('utf8'));
    expect(Buffer.from(kosztorysCsv(k), 'utf8').equals(bajty(oczek.csv.kosztorys))).toBe(true);
  });
  it('wydatki', () => {
    expect(wydatkiCsv(projekt)).toBe(bajty(oczek.csv.wydatki).toString('utf8'));
    expect(Buffer.from(wydatkiCsv(projekt), 'utf8').equals(bajty(oczek.csv.wydatki))).toBe(true);
  });
  it('budżet', () => {
    expect(budzetCsv(b)).toBe(bajty(oczek.csv.budzet).toString('utf8'));
    expect(Buffer.from(budzetCsv(b), 'utf8').equals(bajty(oczek.csv.budzet))).toBe(true);
  });

  it('BOM, CRLF, suma kolumn netto/VAT/brutto = sumy kosztorysu, pozycja bez ceny opisana', () => {
    const tekst = kosztorysCsv(k);
    expect(tekst.charCodeAt(0)).toBe(0xfeff);
    expect(tekst.endsWith('\r\n')).toBe(true);
    const [naglowek = [], ...dane] = parsujCsv(tekst);
    const suma = (n: string) => dane.reduce((s, w) => s + grosze(w[naglowek.indexOf(n)] ?? ''), 0);
    expect(dane).toHaveLength(oczek.kosztorys.pozycje.length);
    expect(suma('Brutto (zł)')).toBe(oczek.kosztorys.razem.bruttoGr);
    expect(suma('Netto (zł)')).toBe(oczek.kosztorys.razem.nettoGr);
    expect(suma('VAT (zł)')).toBe(oczek.kosztorys.razem.vatGr);
    const bezCeny = dane.filter((w) => w[naglowek.indexOf('Źródło ceny')] === 'brak ceny');
    expect(bezCeny.map((w) => w[naglowek.indexOf('Pozycja')])).toEqual(['Furtka, komplet']);
  });

  it('wydatki: parsowanie odtwarza opisy; formuły, plus i minus poprzedzone apostrofem', () => {
    const [naglowek = [], ...dane] = parsujCsv(wydatkiCsv(projekt));
    const kol = (n: string) => dane.map((w) => w[naglowek.indexOf(n)] ?? '');
    const wydatki = costs(projekt).expenses;
    expect(dane).toHaveLength(15);
    expect(kol('Opis')).toEqual(
      wydatki.map((w) => (w.description.startsWith('=') ? `'${w.description}` : w.description)),
    );
    expect(kol('Opis')).toContain("'=SUMA(A1) opłata skarbowa");
    expect(kol('Opis')).toContain('Zaliczka; "fundamenty"');
    expect(kol('Numer dokumentu')).toContain("'-17");
    expect(kol('Płatnik')).toContain("'+48 000 000 000");
    expect(kol('Kwota (zł)').map(grosze)).toEqual(wydatki.map((w) => w.amount));
    expect(kol('Liczba skanów').map(Number)).toEqual(wydatki.map((w) => w.photos.length));
    // W pliku nie ma treści skanów ani ich identyfikatorów.
    expect(wydatkiCsv(projekt)).not.toMatch(/zdj-|data:/);
  });
});

describe('wzorzec kosztorys-dom-pietrowy: PDF kosztorysu', () => {
  /** „1 234,56” ze zwykłymi spacjami — liczone w teście, nie `formatujKwote`. */
  const zl = (gr: number) => {
    const calk = String(Math.floor(gr / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${calk},${String(gr % 100).padStart(2, '0')}`;
  };
  const strony = stronyKosztorysu({
    kosztorys: k,
    budzet: b,
    nazwyEtapow: Object.fromEntries(proces.etapy.map((e) => [e.id, e.nazwa])),
    nazwaProjektu: NAZWA,
    data: DZIS,
  });
  const tekst = strony
    .flatMap((s) => s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : [])))
    .join('\n')
    .replace(/\u00a0/g, ' ');

  it('zawiera sumę brutto, netto i VAT oraz sumę każdego etapu z ręcznego wyliczenia', () => {
    expect(strony.length).toBeGreaterThan(1);
    expect(tekst).toContain(zl(oczek.kosztorys.razem.bruttoGr));
    expect(tekst).toContain(zl(oczek.kosztorys.razem.nettoGr));
    expect(tekst).toContain(zl(oczek.kosztorys.razem.vatGr));
    for (const [etap, s] of Object.entries(oczek.kosztorys.etapy)) {
      expect(tekst, etap).toContain(zl(s.bruttoGr));
    }
  });

  it('data, „niepełny”, pozycja bez ceny, budżet vs wydatki', () => {
    expect(tekst).toContain(DZIS);
    expect(tekst).toContain('niepełny');
    expect(tekst).toContain('Furtka, komplet');
    expect(tekst).toContain(zl(oczek.budzet.razem.planGr));
    expect(tekst).toContain(zl(oczek.budzet.razem.wydatkiGr));
  });
});

describe('właściwości na wzorcu kosztorys-dom-pietrowy (operacje kosztorysu)', () => {
  const idCennika = [
    ...new Set(k.pozycje.flatMap((p) => (p.pozycjaCennikaId ? [p.pozycjaCennikaId] : []))),
  ];

  it('setPriceOverride: zmienia tylko wiersze tej pozycji, sumy = sumy wierszy, netto + VAT = brutto, cofnij przywraca', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...idCennika),
        fc.integer({ min: 0, max: 100_000_000 }),
        fc.boolean(),
        (itemId, amount, includesVat) => {
          const po = wykonajLubRzuc(nowaHistoria(projekt), {
            type: 'setPriceOverride',
            itemId,
            price: { amount, includesVat, date: DZIS },
          });
          const k2 = koszt(po.projekt);
          expect(k2.pozycje.map((p) => p.klucz)).toEqual(k.pozycje.map((p) => p.klucz));
          k2.pozycje.forEach((p, i) => {
            const stara = k.pozycje[i];
            if (p.pozycjaCennikaId === itemId) {
              expect(p.cena).toMatchObject({ kwotaGr: amount, pochodzenie: 'uzytkownik' });
            } else {
              expect([p.nettoGr, p.vatGr, p.bruttoGr]).toEqual([
                stara?.nettoGr,
                stara?.vatGr,
                stara?.bruttoGr,
              ]);
            }
            expect(p.nettoGr + p.vatGr).toBe(p.bruttoGr);
            expect(Number.isSafeInteger(p.bruttoGr) && p.bruttoGr >= 0).toBe(true);
          });
          const suma = (f: (p: Kosztorys['pozycje'][number]) => number) =>
            k2.pozycje.reduce((s, p) => s + f(p), 0);
          expect(k2.razem).toEqual({
            nettoGr: suma((p) => p.nettoGr),
            vatGr: suma((p) => p.vatGr),
            bruttoGr: suma((p) => p.bruttoGr),
          });
          expect(k2.etapy.reduce((s, e) => s + e.bruttoGr, 0)).toBe(k2.razem.bruttoGr);
          expect(cofnij(po).projekt).toEqual(projekt);
        },
      ),
      { numRuns: 40 },
    );
  });

  it('wyższa cena tej samej pozycji nigdy nie obniża sumy brutto', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...idCennika),
        fc.integer({ min: 0, max: 50_000_000 }),
        fc.integer({ min: 0, max: 50_000_000 }),
        fc.boolean(),
        (itemId, a, d, includesVat) => {
          const suma = (amount: number) =>
            koszt(
              wykonajLubRzuc(nowaHistoria(projekt), {
                type: 'setPriceOverride',
                itemId,
                price: { amount, includesVat, date: DZIS },
              }).projekt,
            ).razem.bruttoGr;
          expect(suma(a + d)).toBeGreaterThanOrEqual(suma(a));
        },
      ),
      { numRuns: 25 },
    );
  });

  it('setExpense / removeExpense: wydatki razem zmieniają się dokładnie o kwotę brutto, suma etapów = razem, cofnij przywraca', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...proces.etapy.map((e) => e.id)),
        fc.integer({ min: 1, max: 1_000_000_000 }),
        fc.boolean(),
        fc.subarray(costs(projekt).expenses.map((w) => w.id)),
        (stageId, amount, zwrot, doUsuniecia) => {
          let stan = nowaHistoria(projekt);
          let oczekiwaneRazem = b.razem.wydatkiGr;
          for (const expenseId of doUsuniecia) {
            const przed = stanBudzetu(stan.projekt).razem.wydatkiGr;
            stan = wykonajLubRzuc(stan, { type: 'removeExpense', expenseId });
            // Bez usuniętego wydatku suma maleje (wydatek) albo rośnie (zwrot) — o jego kwotę brutto.
            const w = costs(projekt).expenses.find((x) => x.id === expenseId);
            const roznica = stanBudzetu(stan.projekt).razem.wydatkiGr - przed;
            expect(Math.sign(roznica)).toBe(w?.kind === 'refund' ? 1 : -1);
            expect(Math.abs(roznica)).toBeGreaterThanOrEqual(w?.amount ?? 0);
            oczekiwaneRazem += roznica;
          }
          stan = wykonajLubRzuc(stan, {
            type: 'setExpense',
            expense: {
              id: 'w-nowy',
              date: DZIS,
              stageId,
              kind: zwrot ? 'refund' : 'expense',
              amount,
              includesVat: true,
              description: 'Wydatek z testu właściwości',
              photos: [],
            },
          });
          const b2 = stanBudzetu(stan.projekt);
          expect(b2.razem.wydatkiGr).toBe(oczekiwaneRazem + (zwrot ? -amount : amount));
          expect(b2.etapy.reduce((s, e) => s + e.wydatkiGr, 0)).toBe(b2.razem.wydatkiGr);
          expect(b2.etapy.reduce((s, e) => s + (e.plan?.kwotaGr ?? 0), 0)).toBe(b2.razem.planGr);
          expect(b2.razem.planGr).toBe(b.razem.planGr);
          let wrocony = stan;
          for (let i = 0; i <= doUsuniecia.length; i++) wrocony = cofnij(wrocony);
          expect(wrocony.projekt).toEqual(projekt);
        },
      ),
      { numRuns: 25 },
    );
  });

  it('setCostPlan(null) usuwa kosztorys, cofnij przywraca cały stan co do grosza', () => {
    const po = wykonajLubRzuc(nowaHistoria(projekt), { type: 'setCostPlan', plan: null });
    expect(po.projekt.costs).toBeUndefined();
    const wrocony = cofnij(po).projekt;
    expect(wrocony).toEqual(projekt);
    expect(koszt(wrocony).razem).toEqual(oczek.kosztorys.razem);
    expect(stanBudzetu(wrocony).razem).toEqual(oczek.budzet.razem);
  });
});
