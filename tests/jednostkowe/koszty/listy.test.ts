import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import { schematListyEtapu, type ListaEtapu } from '@/budowa/listy';
import { schematProcesu } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import { schematCennika } from '@/koszty/cennik';
import { kosztorys, type GrupaWariantow } from '@/koszty/kosztorys';
import { cenyPunktow, operacjeCenyPlanowanej, operacjeWydatkuPunktu } from '@/koszty/listy';
import { przedmiar } from '@/koszty/przedmiar';
import { zastosuj } from '@/projekt/operacje';
import { ProjektSchemat, type Projekt } from '@/projekt/schemat';
import { KATALOG_WZORCOW, wczytajWzorzec, ZALOZENIA } from './pomocnicze';

const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const proces = schematProcesu.parse(surowyProces);
const cennik = () => schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
const warianty = (czytaj('kosztorys-dom.warianty-fikcyjne.json') as { grupy: GrupaWariantow[] })
  .grupy;

interface Oczekiwane {
  pozycjeCennika: Record<string, string[]>;
  sumaPozycjiWlasnychGr: number;
  ceny: Record<string, unknown>;
}
const oczek = czytaj('listy-dom.ceny-oczekiwane.json') as Oczekiwane;

const listyZPozycjami = (): ListaEtapu[] => {
  const fikcyjne = (czytaj('listy-fikcyjne.json') as unknown[]).map((l) =>
    schematListyEtapu.parse(l),
  );
  const stanZero = schematListyEtapu.parse(
    JSON.parse(
      readFileSync(new URL('../../../dane/budowa/listy/stan-zero.json', import.meta.url), 'utf8'),
    ),
  );
  return [...fikcyjne, stanZero].map((l) => ({
    ...l,
    // Niezależnie od treści list: pozycjeCennika tylko z pliku oczekiwanego.
    punkty: l.punkty.map(({ pozycjeCennika: _, ...p }) =>
      oczek.pozycjeCennika[p.id] === undefined
        ? p
        : { ...p, pozycjeCennika: oczek.pozycjeCennika[p.id] },
    ),
  }));
};

const projektListy = (): Projekt => {
  const bazowy = wczytajWzorzec('listy-dom');
  return { ...bazowy, costs: czytaj('listy-dom.ceny-koszty.json') as Projekt['costs'] };
};
const koszt = (p: Projekt) =>
  kosztorys(przedmiar(p, null, ZALOZENIA), cennik(), p, null, '2035-01-01', { warianty });

describe('wzorzec listy-dom z kosztami: ceny punktów = ręczny plik (listy-dom-ceny-licz.py)', () => {
  const projekt = projektListy();
  const wynik = cenyPunktow(koszt(projekt), projekt, listyZPozycjami());

  it('projekt wzorcowy przechodzi schemat', () => {
    expect(ProjektSchemat.safeParse(projekt).success).toBe(true);
  });
  it('mapa cen = oczekiwana, co do grosza', () => {
    expect(Object.fromEntries([...wynik].sort(([a], [b]) => a.localeCompare(b)))).toEqual(
      oczek.ceny,
    );
  });
  it('punkt bez danych nie ma wpisu; pozycja spoza cennika nie daje planu', () => {
    expect(wynik.has('t-dz-przylaczenia')).toBe(false);
    expect(wynik.get('t-dz-ocena')?.planGr).toBeNull();
  });
  it('suma wlasneGr ≤ suma pozycji własnych kosztorysu', () => {
    const k = koszt(projekt);
    const wlasne = k.pozycje
      .filter((p) => p.zrodlo === 'wlasna')
      .reduce((s, p) => s + p.bruttoGr, 0);
    const suma = [...wynik.values()].reduce((s, c) => s + c.wlasneGr, 0);
    expect(wlasne).toBe(oczek.sumaPozycjiWlasnychGr);
    expect(suma).toBeLessThanOrEqual(wlasne);
  });
  it('bez listy: zModeluGr = 0, własne i wydatki zostają', () => {
    const m = cenyPunktow(koszt(projekt), projekt);
    expect(m.get('sz-szalunki')).toEqual({
      planGr: null,
      zModeluGr: 0,
      wlasneGr: 0,
      wydatkiGr: 3000000,
      podwojne: false,
    });
  });
  it('bez checkItemId i listy: pusta mapa', () => {
    const k = kosztorys_dom();
    expect(cenyPunktow(k.k, k.p).size).toBe(0);
  });
});

function kosztorys_dom() {
  const p = wczytajWzorzec('kosztorys-dom');
  return { p, k: koszt(p) };
}

describe('budżet z etapami list', () => {
  const projekt = projektListy();
  const k = koszt(projekt);
  const etapyList = ['finanse', ...proces.etapy.map((e) => e.id), 'po-budowie'];

  it('wiersz etapu `finanse` tylko przy wydatkach, bez ostrzeżenia „nieznany etap”', () => {
    const b = budzet(k, projekt, proces, null, etapyList);
    const fin = b.etapy.find((e) => e.etap === 'finanse');
    expect(fin).toMatchObject({ znany: true, wydatkiGr: 5000, wydatkow: 1, plan: null });
    expect(b.etapy[0]?.etap).toBe('finanse');
    expect(b.etapy.some((e) => e.etap === 'po-budowie')).toBe(false);
    expect(b.ostrzezenia.some((o) => o.etap === 'finanse' && o.rodzaj === 'nieznany-etap')).toBe(
      false,
    );
  });
  it('bez etapów list ten sam wydatek ostrzega „nieznany etap”', () => {
    const b = budzet(k, projekt, proces);
    expect(b.ostrzezenia.some((o) => o.etap === 'finanse' && o.rodzaj === 'nieznany-etap')).toBe(
      true,
    );
  });
  it('tabela kosztorys-dom bez checkItemId niezależna od etapów list (poza kolejnością list)', () => {
    const { p, k: kd } = kosztorys_dom();
    const a = budzet(kd, p, proces);
    const b = budzet(kd, p, proces, null, etapyList);
    expect(b.razem).toEqual(a.razem);
    expect(b.etapy.map((e) => e.etap)).toEqual(a.etapy.map((e) => e.etap));
    expect(b.ostrzezenia).toEqual(a.ostrzezenia);
  });
});

describe('operacje wydatku i ceny planowanej', () => {
  const wydatek = {
    id: 'w-1',
    date: '2027-05-01',
    stageId: 'finanse',
    kind: 'expense' as const,
    amount: 12345,
    includesVat: true,
    description: 'Wydatek z punktu',
    photos: [],
    checkItemId: 't-fin-budzet',
  };
  const bazowy = wczytajWzorzec('listy-dom');

  it('bez kosztorysu: batch [setCostPlan, setExpense], jedno cofnięcie', () => {
    const op = operacjeWydatkuPunktu(bazowy, wydatek, 'ceny-fikcyjne');
    expect(op).toMatchObject({ type: 'batch' });
    const w = zastosuj(bazowy, op);
    expect(w.ok).toBe(true);
    if (w.ok) {
      expect(w.wartosc.projekt.costs?.expenses).toEqual([wydatek]);
      expect(w.wartosc.projekt.costs?.priceSetId).toBe('ceny-fikcyjne');
    }
  });
  it('z kosztorysem: sam setExpense', () => {
    const p = projektListy();
    expect(operacjeWydatkuPunktu(p, wydatek, 'x')).toEqual({
      type: 'setExpense',
      expense: wydatek,
    });
  });
  it('cena planowana: pozycja własna kpl × 1 z checkItemId', () => {
    const p = projektListy();
    const op = operacjeCenyPlanowanej(
      p,
      {
        id: 'cena-1',
        nazwa: 'Plan punktu',
        etapId: 'stan-zero',
        punktId: 'sz-szalunki',
        kwotaGr: 5000,
        zVat: true,
      },
      'x',
    );
    expect(op).toEqual({
      type: 'setCostItem',
      item: {
        id: 'cena-1',
        name: 'Plan punktu',
        stageId: 'stan-zero',
        unit: 'kpl',
        quantity: 1,
        unitPrice: 5000,
        includesVat: true,
        checkItemId: 'sz-szalunki',
      },
    });
    const w = zastosuj(p, op);
    expect(w.ok).toBe(true);
    if (w.ok) {
      const m = cenyPunktow(koszt(w.wartosc.projekt), w.wartosc.projekt, listyZPozycjami());
      expect(m.get('sz-szalunki')).toMatchObject({
        wlasneGr: 5000,
        planGr: 123800,
        podwojne: true,
      });
    }
  });
  it('cena planowana bez kosztorysu: batch ze stawką i regionem', () => {
    const op = operacjeCenyPlanowanej(
      bazowy,
      {
        id: 'cena-2',
        nazwa: 'P',
        etapId: 'finanse',
        punktId: 'moj-wykop001',
        kwotaGr: 1,
        zVat: false,
        kluczStawki: 'vat-podstawowa',
      },
      'ceny-fikcyjne',
      '14',
    );
    expect(op).toMatchObject({
      type: 'batch',
      ops: [
        { type: 'setCostPlan', plan: { priceSetId: 'ceny-fikcyjne', region: '14' } },
        { type: 'setCostItem' },
      ],
    });
    expect(zastosuj(bazowy, op).ok).toBe(true);
  });
});

describe('własności i wydajność', () => {
  it('wydatki: suma po punktach = suma wydatków z checkItemId (zwroty odejmują)', () => {
    const k = kosztorys([], cennik(), {}, null, '2035-01-01');
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            punkt: fc.constantFrom('a', 'b', 'c', undefined),
            kwota: fc.integer({ min: 1, max: 100_000_000 }),
            zwrot: fc.boolean(),
          }),
          { maxLength: 40 },
        ),
        (wydatki) => {
          const costs = {
            priceSetId: 'x',
            region: 'PL' as const,
            prices: {},
            vatRates: {},
            variants: {},
            budget: {},
            items: [],
            expenses: wydatki.map((w, i) => ({
              id: `w-${i}`,
              date: '2027-01-01',
              stageId: 'finanse',
              kind: w.zwrot ? ('refund' as const) : ('expense' as const),
              amount: w.kwota,
              includesVat: true,
              description: 'x',
              photos: [],
              ...(w.punkt === undefined ? {} : { checkItemId: w.punkt }),
            })),
          };
          const m = cenyPunktow(k, { costs });
          const oczekiwane = wydatki.reduce(
            (s, w) => (w.punkt === undefined ? s : s + (w.zwrot ? -w.kwota : w.kwota)),
            0,
          );
          expect([...m.values()].reduce((s, c) => s + c.wydatkiGr, 0)).toBe(oczekiwane);
        },
      ),
    );
  });
  it('kwoty poza zakresem są ograniczone do ±(2⁵³ − 1), brak wiersza pozycji własnej = 0', () => {
    const k = kosztorys([], cennik(), {}, null, '2035-01-01');
    const wydatek = (i: number, kind: 'expense' | 'refund', punkt: string) => ({
      id: `w-${i}`,
      date: '2027-01-01',
      stageId: 'finanse',
      kind,
      amount: 100_000_000_000,
      includesVat: true,
      description: 'x',
      photos: [],
      checkItemId: punkt,
    });
    const costs = {
      priceSetId: 'x',
      region: 'PL' as const,
      prices: {},
      vatRates: {},
      variants: {},
      budget: {},
      items: [
        {
          id: 'wlasna-x',
          name: 'x',
          stageId: 'finanse',
          unit: 'kpl' as const,
          quantity: 1,
          unitPrice: 1,
          includesVat: true,
          checkItemId: 'p-brak',
        },
      ],
      expenses: Array.from({ length: 100_000 }, (_, i) => [
        wydatek(2 * i, 'expense', 'duzo'),
        wydatek(2 * i + 1, 'refund', 'malo'),
      ]).flat(),
    };
    const m = cenyPunktow(k, { costs });
    expect(m.get('duzo')?.wydatkiGr).toBe(Number.MAX_SAFE_INTEGER);
    expect(m.get('malo')?.wydatkiGr).toBe(-Number.MAX_SAFE_INTEGER);
    expect(m.get('p-brak')).toMatchObject({ wlasneGr: 0, planGr: 0, podwojne: false });
  });
  it('2000 wydatków < 10 ms', () => {
    const k = kosztorys([], cennik(), {}, null, '2035-01-01');
    const costs = {
      priceSetId: 'x',
      region: 'PL' as const,
      prices: {},
      vatRates: {},
      variants: {},
      budget: {},
      items: [],
      expenses: Array.from({ length: 2000 }, (_, i) => ({
        id: `w-${i}`,
        date: '2027-01-01',
        stageId: 'finanse',
        kind: 'expense' as const,
        amount: 100 + i,
        includesVat: true,
        description: 'x',
        photos: [],
        checkItemId: `p-${i % 300}`,
      })),
    };
    cenyPunktow(k, { costs }); // rozgrzewka
    const t = performance.now();
    cenyPunktow(k, { costs });
    expect(performance.now() - t).toBeLessThan(10);
  });
});
