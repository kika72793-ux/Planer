import fc from 'fast-check';
import { readFileSync } from 'node:fs';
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
  wczytajUstawieniaBazyCen,
  zmianaCeny,
  type KontekstCelow,
  type UstawieniaBazyCen,
} from '@/koszty/bazaCen';
import { schematCennika } from '@/koszty/cennik';
import { kosztorys } from '@/koszty/kosztorys';
import { schematZestawuMaterialow } from '@/koszty/materialy';
import { przedmiar } from '@/koszty/przedmiar';
import type { Notowanie, Projekt } from '@/projekt/schemat';
import { KATALOG_WZORCOW, wczytajWzorzec, ZALOZENIA } from './pomocnicze';

const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const cennik = schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
const kontekst: KontekstCelow = {
  cennik,
  materialy: schematZestawuMaterialow.parse(materialyDane),
};
const USTAWIENIA: UstawieniaBazyCen = {
  ...(bazaCenDane as Omit<UstawieniaBazyCen, 'dniAktualnosci'>),
  dniAktualnosci: bazaCenDane.dniAktualnosci,
};

interface Oczekiwane {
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
const oczekiwane = czytaj('ceny-dom.ceny-oczekiwane.json') as Oczekiwane;
const dom = wczytajWzorzec('ceny-dom');
const wym = <T>(x: T | undefined | null): T => {
  if (x === undefined || x === null) throw new Error('Brak oczekiwanej wartości');
  return x;
};
const costs = wym(dom.costs);
const QUOTES = wym(costs.quotes);
const SHOPS = wym(costs.shops);
const cel = (klucz: string) => {
  const i = klucz.indexOf(':');
  return { kind: klucz.slice(0, i) as 'price-item' | 'material', id: klucz.slice(i + 1) };
};
const DZIEN = oczekiwane.dzien;

const nowe = (n: Partial<Notowanie> & { id: string }): Notowanie => ({
  target: { kind: 'price-item', id: 'okna-material' },
  shopId: 'sklep-a',
  amount: 1000,
  includesVat: true,
  unit: 'szt',
  date: '2026-05-01',
  source: { kind: 'receipt' },
  ...n,
});
const zNotowan = (quotes: Notowanie[], shops = costs.shops): Pick<Projekt, 'costs'> => ({
  costs: { ...costs, shops, quotes },
});

describe('baza cen — wzorzec ceny-dom (niezależny skrypt ceny-licz.py)', () => {
  it('wzorzec ma 4 sklepy i 60 notowań', () => {
    expect(costs.shops).toHaveLength(4);
    expect(costs.quotes).toHaveLength(60);
  });

  it('próg nieaktualności pochodzi z danych i zgadza się z oczekiwaniami', () => {
    expect(wczytajUstawieniaBazyCen(bazaCenDane)).toEqual({ ok: true, wartosc: bazaCenDane });
    expect(oczekiwane.dniAktualnosci).toBe(bazaCenDane.dniAktualnosci);
  });

  it('historia każdego celu', () => {
    for (const [klucz, ids] of Object.entries(oczekiwane.historia)) {
      expect(historiaCen(dom, cel(klucz)).map((n) => n.id)).toEqual(ids);
    }
    expect(oczekiwane.historia['price-item:okna-material']).toHaveLength(8);
  });

  it('aktualne notowania per sklep', () => {
    for (const [klucz, lista] of Object.entries(oczekiwane.aktualne)) {
      const wynik = aktualneNotowania(dom, cel(klucz), DZIEN, USTAWIENIA).map((a) => ({
        sklepId: a.sklepId,
        notowanieId: a.notowanie.id,
        wiekDni: a.wiekDni,
        nieaktualne: a.nieaktualne,
      }));
      expect(wynik).toEqual(lista);
    }
  });

  it('brutto notowań (stawka z costs.vatRates; netto bez stawki → null)', () => {
    for (const n of QUOTES) {
      const opis = opisCelu(n.target, kontekst);
      const stawka = opis ? costs.vatRates[opis.kluczStawki] : undefined;
      expect(bruttoNotowania(n, stawka), n.id).toBe(oczekiwane.brutto[n.id]);
    }
    expect(Object.values(oczekiwane.brutto)).toContain(null);
  });

  it('zmiany ceny (dwa najnowsze notowania sklepu)', () => {
    for (const [k, zmiana] of Object.entries(oczekiwane.zmiany)) {
      const [rodzaj, id, sklep] = k.split(':') as [string, string, string];
      const h = historiaCen(dom, cel(`${rodzaj}:${id}`), sklep);
      expect(zmianaCeny(h), k).toEqual(zmiana);
    }
  });

  it('ostrzeżenia (rodzaj i id)', () => {
    const w = ostrzezeniaBazyCen(dom, kontekst, DZIEN).map(({ rodzaj, id }) => ({ rodzaj, id }));
    expect(w).toEqual(oczekiwane.ostrzezenia);
  });
});

describe('historiaCen i aktualneNotowania', () => {
  it('bez kosztorysu i dla nieznanego celu — puste', () => {
    expect(historiaCen({}, { kind: 'material', id: 'x' })).toEqual([]);
    expect(aktualneNotowania({}, { kind: 'material', id: 'x' }, DZIEN, USTAWIENIA)).toEqual([]);
    expect(ostrzezeniaBazyCen({}, kontekst, DZIEN)).toEqual([]);
  });

  it('tego samego dnia rozstrzyga id rosnąco', () => {
    const p = zNotowan([nowe({ id: 'b' }), nowe({ id: 'a' })]);
    expect(historiaCen(p, { kind: 'price-item', id: 'okna-material' }).map((n) => n.id)).toEqual([
      'a',
      'b',
    ]);
  });

  it('granica 90/91 dni i brak notowań z przyszłości', () => {
    const p = zNotowan([
      nowe({ id: 'a', date: '2026-03-03' }), // 90 dni przed 2026-06-01
      nowe({ id: 'b', shopId: 'hurtownia-b', date: '2026-03-02' }), // 91
      nowe({ id: 'c', shopId: 'sklep-d', date: '2026-06-02' }), // jutro
    ]);
    const w = aktualneNotowania(p, { kind: 'price-item', id: 'okna-material' }, '2026-06-01', {
      dniAktualnosci: 90,
    });
    expect(w.map((a) => [a.sklepId, a.wiekDni, a.nieaktualne])).toEqual([
      ['sklep-a', 90, false],
      ['hurtownia-b', 91, true],
    ]);
  });

  it('klucze z prototypu jako id celu — brak wyniku, nie wyjątek', () => {
    for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const c = { kind: 'material' as const, id };
      expect(historiaCen(dom, c)).toEqual([]);
      expect(aktualneNotowania(dom, c, DZIEN, USTAWIENIA)).toEqual([]);
      expect(opisCelu(c, kontekst)).toBeNull();
    }
    expect(
      opisCelu({ kind: 'price-item', id: 'constructor' }, { cennik: null, materialy: null }),
    ).toBeNull();
  });

  it('2000 notowań liczone szybko', () => {
    const quotes = Array.from({ length: 2000 }, (_, i) =>
      nowe({
        id: `n-${i}`,
        shopId: wym(SHOPS[i % 4]).id,
        date: `2026-0${(i % 5) + 1}-1${i % 9}`,
        amount: 100 + i,
      }),
    );
    const p = zNotowan(quotes);
    const c = { kind: 'price-item' as const, id: 'okna-material' };
    const przebieg = () => {
      const t0 = performance.now();
      historiaCen(p, c);
      aktualneNotowania(p, c, DZIEN, USTAWIENIA);
      return performance.now() - t0;
    };
    for (let i = 0; i < 3; i++) przebieg(); // rozgrzewka JIT
    const najlepszy = Math.min(...Array.from({ length: 15 }, przebieg));
    expect(najlepszy).toBeLessThan(10);
  });

  it('właściwość: aktualne ⊆ historia, jedno na sklep, najnowsze', () => {
    const dzien = fc
      .integer({ min: 0, max: 400 })
      .map((d) => new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10));
    const notowanie = fc.record({
      shopId: fc.constantFrom('sklep-a', 'hurtownia-b', 'sklep-online-c', 'sklep-d'),
      date: dzien,
      amount: fc.integer({ min: 1, max: 10_000_000 }),
    });
    fc.assert(
      fc.property(fc.array(notowanie, { maxLength: 30 }), dzien, (lista, dzis) => {
        const quotes = lista.map((x, i) => nowe({ id: `n-${i}`, ...x }));
        const p = zNotowan(quotes);
        const c = { kind: 'price-item' as const, id: 'okna-material' };
        const hist = historiaCen(p, c);
        const akt = aktualneNotowania(p, c, dzis, USTAWIENIA);
        expect(new Set(akt.map((a) => a.sklepId)).size).toBe(akt.length);
        for (const a of akt) {
          expect(hist).toContain(a.notowanie);
          expect(a.notowanie.date <= dzis).toBe(true);
          const nowsze = hist.filter(
            (n) => n.shopId === a.sklepId && n.date <= dzis && n.date > a.notowanie.date,
          );
          expect(nowsze).toEqual([]);
        }
        const sklepyZDanymi = new Set(hist.filter((n) => n.date <= dzis).map((n) => n.shopId));
        expect(akt.map((a) => a.sklepId).sort()).toEqual([...sklepyZDanymi].sort());
      }),
    );
  });
});

describe('bruttoNotowania', () => {
  it('z VAT → kwota; netto → kwota + VAT (połowa w górę); netto bez stawki → null', () => {
    expect(bruttoNotowania({ amount: 12345, includesVat: true }, null)).toBe(12345);
    expect(bruttoNotowania({ amount: 1000, includesVat: false }, 2300)).toBe(1230);
    expect(bruttoNotowania({ amount: 1, includesVat: false }, 5000)).toBe(2); // 1,5 → 2
    expect(bruttoNotowania({ amount: 1000, includesVat: false }, 0)).toBe(1000);
    expect(bruttoNotowania({ amount: 1000, includesVat: false }, null)).toBeNull();
    expect(bruttoNotowania({ amount: 1000, includesVat: false }, undefined)).toBeNull();
  });

  it('właściwość: z VAT brutto = kwota', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100_000_000_000 }),
        fc.option(fc.integer({ min: 0, max: 10_000 })),
        (amount, st) => bruttoNotowania({ amount, includesVat: true }, st) === amount,
      ),
    );
  });
});

describe('zmianaCeny', () => {
  it('wzrost, spadek, zaokrąglenie połowy od zera', () => {
    const a = nowe({ id: 'a', date: '2026-01-01', amount: 200 });
    const b = nowe({ id: 'b', date: '2026-02-01', amount: 210 });
    expect(zmianaCeny([b, a])).toEqual({ roznicaGr: 10, roznicaBp: 500 });
    expect(zmianaCeny([a, b])).toEqual({ roznicaGr: -10, roznicaBp: -476 });
    const c = nowe({ id: 'c', amount: 20_001 });
    const d = nowe({ id: 'd', amount: 20_000 });
    expect(zmianaCeny([c, d])).toEqual({ roznicaGr: 1, roznicaBp: 1 }); // 0,5 bp → 1
    expect(zmianaCeny([d, c])).toEqual({ roznicaGr: -1, roznicaBp: 0 });
    expect(zmianaCeny([d, nowe({ id: 'e', amount: 20_000 })])).toEqual({
      roznicaGr: 0,
      roznicaBp: 0,
    });
  });

  it('za mało notowań albo różne sklepy, jednostki, podstawa VAT → null', () => {
    const a = nowe({ id: 'a' });
    expect(zmianaCeny([])).toBeNull();
    expect(zmianaCeny([a])).toBeNull();
    expect(zmianaCeny([a, nowe({ id: 'b', shopId: 'sklep-d' })])).toBeNull();
    expect(zmianaCeny([a, nowe({ id: 'b', unit: 'kpl' })])).toBeNull();
    expect(zmianaCeny([a, nowe({ id: 'b', includesVat: false })])).toBeNull();
  });
});

describe('cenaZNotowania i kosztorys', () => {
  const n = wym(QUOTES[0]);
  const sklep = wym(SHOPS[0]);

  it('cena: kwota, VAT, data, źródło „<sklep>, <rodzaj>” i quoteId', () => {
    const etykieta = {
      receipt: 'paragon',
      shelf: 'cena z półki',
      website: 'strona sklepu',
      offer: 'oferta',
      phone: 'telefon',
      other: 'inne',
    }[n.source.kind];
    const c = cenaZNotowania(n, sklep);
    expect(c).toEqual({
      amount: n.amount,
      includesVat: n.includesVat,
      date: n.date,
      source: `${sklep.name}, ${etykieta}`,
      quoteId: n.id,
    });
    expect(
      cenaZNotowania(nowe({ id: 'x', source: { kind: 'phone' } }), { name: 'Sklep' }).source,
    ).toBe('Sklep, telefon');
  });

  const przedm = przedmiar(dom, null, ZALOZENIA);
  const licz = (p: Pick<Projekt, 'costs'>) => kosztorys(przedm, cennik, p, null, DZIEN);

  it('„Użyj w kosztorysie” = ręczne nadpisanie tej kwoty (te same sumy)', () => {
    const nowa = nowe({ id: 'nowe-1', amount: 77_000, includesVat: false, date: '2026-05-30' });
    const z = (cena: object): Pick<Projekt, 'costs'> => ({
      costs: {
        ...costs,
        quotes: [...QUOTES, nowa],
        prices: { ...costs.prices, 'okna-material': cena as never },
      },
    });
    const zNotowania = licz(z(cenaZNotowania(nowa, wym(SHOPS[0]))));
    const reczne = licz(z({ amount: 77_000, includesVat: false, date: '2026-05-30' }));
    expect(zNotowania.razem).toEqual(reczne.razem);
    expect(zNotowania.pozycje.map((x) => [x.klucz, x.nettoGr, x.vatGr, x.bruttoGr])).toEqual(
      reczne.pozycje.map((x) => [x.klucz, x.nettoGr, x.vatGr, x.bruttoGr]),
    );
    const okno = wym(zNotowania.pozycje.find((x) => x.pozycjaCennikaId === 'okna-material'));
    expect(okno.cena).toMatchObject({
      rodzajZrodla: 'notowanie',
      zrodlo: 'Sklep A (fikcyjny), paragon',
    });
    expect(
      wym(reczne.pozycje.find((x) => x.pozycjaCennikaId === 'okna-material')).cena?.rodzajZrodla,
    ).toBe('uzytkownik');
  });

  it('quoteId usuniętego notowania zostaje: zwykłe nadpisanie + ostrzeżenie w bazie cen', () => {
    const k = licz(dom);
    const dach = wym(k.pozycje.find((x) => x.pozycjaCennikaId === 'dach-material'));
    expect(dach.cena?.rodzajZrodla).toBe('uzytkownik');
    expect(
      ostrzezeniaBazyCen(dom, kontekst, DZIEN).some((o) => o.rodzaj === 'usuniete-notowanie'),
    ).toBe(true);
  });
});

describe('ustawienia bazy cen', () => {
  it('odrzuca zły próg i nieznane pola', () => {
    for (const zle of [
      { ...bazaCenDane, dniAktualnosci: 0 },
      { ...bazaCenDane, dniAktualnosci: 1.5 },
      { ...bazaCenDane, dodatkowe: 1 },
      null,
    ]) {
      const w = wczytajUstawieniaBazyCen(zle);
      expect(w.ok).toBe(false);
    }
  });
});
