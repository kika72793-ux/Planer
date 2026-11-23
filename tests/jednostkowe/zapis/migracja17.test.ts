import { readdirSync, readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import { ProjektSchemat, opiszBledy, type Projekt } from '@/projekt/schemat';
import { MIGRACJE, migruj } from '@/zapis/migracje';

// E18-01a (ADR-047): migracja 16 → 17 — tylko numer wersji (baza cen opcjonalna).

const KATALOG = new URL('../../wzorcowe/', import.meta.url);
const plik = (nazwa: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(nazwa, KATALOG), 'utf8')) as Record<string, unknown>;

const kosztorys = () => ({
  priceSetId: 'ceny-pl',
  region: 'PL',
  prices: {},
  vatRates: {},
  variants: {},
  budget: {},
  items: [],
  expenses: [],
});
const sklep = (i: number) => ({
  id: `sklep-${i}`,
  name: `Sklep ${i}`,
  region: 'PL',
  kind: 'store',
});
const notowanie = (i: number, nad: Record<string, unknown> = {}) => ({
  id: `notowanie-${i}`,
  target: { kind: 'material', id: 'cement' },
  shopId: 'sklep-0',
  amount: 2500,
  includesVat: true,
  unit: 'opak',
  date: '2027-03-01',
  source: { kind: 'receipt' },
  ...nad,
});
const zCosts = (costs: Record<string, unknown>) => ({
  ...projektDemo(),
  costs: { ...kosztorys(), ...costs },
});
const bledy = (dane: unknown): string[] => {
  const w = ProjektSchemat.safeParse(dane);
  return w.success ? [] : opiszBledy(w.error);
};

describe('migracja 16 → 17 (E18-01a, ADR-047): baza cen', () => {
  it('plik wzorcowy v16 (kosztorys z nadpisaniami, wydatkami ze skanem, wariantami) → oczekiwany v17 przeliczony ręcznie', () => {
    const stary = plik('stary-format-v16-kosztorys.planer.json');
    expect(stary.schemaVersion).toBe(16);
    const w = migruj(stary);
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v16-kosztorys.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('wzorzec v16: nadpisania cen, wydatek ze skanami, warianty; historia ma setPriceOverride i batch i odtwarza projekt', () => {
    const w = migruj(plik('stary-format-v16-kosztorys.planer.json'));
    if (!w.ok) throw new Error(w.blad.komunikat);
    const docelowy = ProjektSchemat.parse(w.wartosc.dane);
    expect(Object.keys(docelowy.costs?.prices ?? {})).toHaveLength(2);
    expect(docelowy.costs?.expenses.map((e) => e.photos.length)).toEqual([2, 0]);
    expect(Object.keys(docelowy.costs?.variants ?? {})).toHaveLength(1);
    const rodzaje = new Set(docelowy.history.map((h) => h.op.type));
    for (const r of ['setCostPlan', 'setPriceOverride', 'setExpense', 'batch']) {
      expect(rodzaje.has(r as never)).toBe(true);
    }
    const { costs: _k, procedures: _p, checklist: _c, construction: _b, ...reszta } = docelowy;
    const pusty: Projekt = { ...reszta, objects: [], history: [] };
    let stan = nowaHistoria(pusty);
    for (const wpis of docelowy.history) {
      const nastepny = wykonaj(stan, wpis.op, new Date(wpis.time));
      if (!nastepny.ok) throw new Error(nastepny.blad.komunikaty.join('\n'));
      stan = nastepny.wartosc;
    }
    expect(stan.projekt.costs).toEqual(docelowy.costs);
  });

  it('zmienia tylko numer — także historię i dziwne dane zostawia bez zmian', () => {
    const m = MIGRACJE[16];
    if (!m) throw new Error('brak migracji 16');
    expect(m({ ...projektDemo(), schemaVersion: 16 })).toEqual({
      ...projektDemo(),
      schemaVersion: 17,
    });
    expect(m({ schemaVersion: 16, objects: 'zle', history: [null] })).toEqual({
      schemaVersion: 17,
      objects: 'zle',
      history: [null],
    });
  });

  it('plik wersji 17 z bazą cen dla aplikacji znającej schemat 16 — „nowsza-wersja”', () => {
    const v17 = zCosts({ shops: [sklep(0)], quotes: [notowanie(0)] });
    expect(bledy(v17)).toEqual([]);
    const w = migruj(v17, MIGRACJE, 16);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('schemat 17: granice bazy cen (E18-01a)', () => {
  const sklepy = (n: number) => Array.from({ length: n }, (_, i) => sklep(i));
  const notowania = (n: number) => Array.from({ length: n }, (_, i) => notowanie(i));
  const zakupy = (n: number) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`mat-${i}`, { bought: true }]));

  it('12 sklepów tak, 13 nie', () => {
    expect(bledy(zCosts({ shops: sklepy(12) }))).toEqual([]);
    expect(bledy(zCosts({ shops: sklepy(13) })).length).toBeGreaterThan(0);
  });

  it('2000 notowań tak, 2001 nie', () => {
    expect(bledy(zCosts({ shops: sklepy(1), quotes: notowania(2000) }))).toEqual([]);
    expect(bledy(zCosts({ shops: sklepy(1), quotes: notowania(2001) })).length).toBeGreaterThan(0);
  });

  it('500 zakupów tak, 501 nie', () => {
    expect(bledy(zCosts({ purchases: zakupy(500) }))).toEqual([]);
    expect(bledy(zCosts({ purchases: zakupy(501) })).join()).toMatch(/Najwyżej 500/);
  });

  it('kwota notowania: 0 odrzucona, 1 i 10¹¹ tak, 10¹¹ + 1 i 0,5 gr odrzucone', () => {
    const z = (amount: number) =>
      bledy(zCosts({ shops: sklepy(1), quotes: [notowanie(0, { amount })] }));
    expect(z(0).length).toBeGreaterThan(0);
    expect(z(1)).toEqual([]);
    expect(z(100_000_000_000)).toEqual([]);
    expect(z(100_000_000_001).length).toBeGreaterThan(0);
    expect(z(0.5).length).toBeGreaterThan(0);
  });

  it('searchUrl: https z jednym {q} tak; http, bez {q}, dwa {q}, javascript:, > 300 zn. nie', () => {
    const z = (searchUrl: string) => bledy(zCosts({ shops: [{ ...sklep(0), searchUrl }] }));
    expect(z('https://sklep.example/szukaj?q={q}')).toEqual([]);
    expect(z('http://sklep.example/szukaj?q={q}').length).toBeGreaterThan(0);
    expect(z('https://sklep.example/szukaj').length).toBeGreaterThan(0);
    expect(z('https://sklep.example/{q}?q={q}').length).toBeGreaterThan(0);
    expect(z('javascript:alert({q})').length).toBeGreaterThan(0);
    const dlugi = (n: number) => `https://s.pl/${'a'.repeat(n - 12 - 4)}{q}`;
    expect(dlugi(300)).toHaveLength(300);
    expect(z(dlugi(300))).toEqual([]);
    expect(z(dlugi(301)).length).toBeGreaterThan(0);
  });

  it('notowanie z nieznanym shopId odrzucone; ze sklepem tak', () => {
    const bez = bledy(zCosts({ shops: sklepy(1), quotes: [notowanie(0, { shopId: 'brak' })] }));
    expect(bez.join()).toMatch(/Nie ma sklepu „brak”/);
    expect(bledy(zCosts({ quotes: [notowanie(0)] })).length).toBeGreaterThan(0);
    expect(bledy(zCosts({ shops: sklepy(1), quotes: [notowanie(0)] }))).toEqual([]);
  });

  it('powtórzone id: dwa notowania, sklep i notowanie, notowanie i obiekt', () => {
    const s = sklepy(1);
    expect(bledy(zCosts({ shops: s, quotes: [notowanie(0), notowanie(0)] })).join()).toMatch(
      /Powtórzony identyfikator „notowanie-0”/,
    );
    expect(bledy(zCosts({ shops: s, quotes: [notowanie(0, { id: 'sklep-0' })] })).join()).toMatch(
      /Powtórzony identyfikator „sklep-0”/,
    );
    const dom = projektDemo().objects[0];
    if (dom) {
      expect(bledy(zCosts({ shops: s, quotes: [notowanie(0, { id: dom.id })] })).join()).toMatch(
        /Powtórzony identyfikator/,
      );
    }
  });

  it('data notowania 2027-02-29 odrzucona, 2028-02-29 tak', () => {
    const z = (date: string) =>
      bledy(zCosts({ shops: sklepy(1), quotes: [notowanie(0, { date })] }));
    expect(z('2027-02-29').length).toBeGreaterThan(0);
    expect(z('2028-02-29')).toEqual([]);
  });

  it('usage.per = 0 odrzucone, 1 tak; qty 0 odrzucone', () => {
    const z = (usage: unknown) => bledy(zCosts({ purchases: { cement: { usage } } }));
    expect(z({ qty: 1, per: 0 }).length).toBeGreaterThan(0);
    expect(z({ qty: 0, per: 1 }).length).toBeGreaterThan(0);
    expect(z({ qty: 1, per: 1 })).toEqual([]);
    expect(z({ qty: 1_000_000, per: 1_000_000 })).toEqual([]);
    expect(z({ qty: 1_000_001, per: 1 }).length).toBeGreaterThan(0);
  });

  it('quantity zakupu: 0 i 10⁹ tak, 10⁹ + 1 i ułamek nie', () => {
    const z = (quantity: number) => bledy(zCosts({ purchases: { cement: { quantity } } }));
    expect(z(0)).toEqual([]);
    expect(z(1_000_000_000)).toEqual([]);
    expect(z(1_000_000_001).length).toBeGreaterThan(0);
    expect(z(1.5).length).toBeGreaterThan(0);
  });

  it('name sklepu: 80 znaków tak, 81 nie, pusty nie', () => {
    const z = (name: string) => bledy(zCosts({ shops: [{ ...sklep(0), name }] }));
    expect(z('a'.repeat(80))).toEqual([]);
    expect(z('a'.repeat(81)).length).toBeGreaterThan(0);
    expect(z(' ').length).toBeGreaterThan(0);
  });

  it('pozostałe pola: jednostka, rodzaj, region, kod, produkt, dostawa, quoteId w nadpisaniu', () => {
    const q = (nad: Record<string, unknown>) =>
      bledy(zCosts({ shops: sklepy(1), quotes: [notowanie(0, nad)] }));
    expect(q({ unit: 'kg' })).toEqual([]);
    expect(q({ unit: 'ha' }).length).toBeGreaterThan(0);
    expect(q({ code: 'AB-12' })).toEqual([]);
    expect(q({ code: 'AB 12' }).length).toBeGreaterThan(0);
    expect(q({ code: '1'.repeat(41) }).length).toBeGreaterThan(0);
    expect(q({ product: 'p'.repeat(121) }).length).toBeGreaterThan(0);
    expect(q({ source: { kind: 'inne' } }).length).toBeGreaterThan(0);
    expect(q({ target: { kind: 'item', id: 'x' } }).length).toBeGreaterThan(0);
    expect(bledy(zCosts({ shops: [{ ...sklep(0), region: '03' }] })).length).toBeGreaterThan(0);
    expect(bledy(zCosts({ shops: [{ ...sklep(0), kind: 'kiosk' }] })).length).toBeGreaterThan(0);
    expect(
      bledy(zCosts({ shops: [{ ...sklep(0), delivery: { amount: 1.5, includesVat: true } }] }))
        .length,
    ).toBeGreaterThan(0);
    const cena = { amount: 100, includesVat: true, date: '2027-03-01', quoteId: 'nie-ma-takiego' };
    expect(bledy(zCosts({ prices: { cement: cena } }))).toEqual([]);
  });
});

describe('własność: dowolny poprawny projekt v16 → poprawny v17 (E18-01a)', () => {
  const wzorce = readdirSync(KATALOG)
    .filter((p) => p.endsWith('.planer.json'))
    .map((p) => plik(p))
    .filter((d) => d.schemaVersion === 19)
    .map((d) => ({ ...d, schemaVersion: 16 }) as Record<string, unknown>);

  const dzien = fc
    .integer({ min: 0, max: 3650 })
    .map((n) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10));
  const kosztorysLosowy = fc.option(
    fc.record({
      ceny: fc.array(
        fc.record({ amount: fc.integer({ min: 0, max: 100_000_000_000 }), date: dzien }),
        { maxLength: 5 },
      ),
      wydatki: fc.integer({ min: 0, max: 4 }),
    }),
    { nil: undefined },
  );

  it('migracja 16 → 17 zachowuje poprawność i zmienia tylko numer', () => {
    expect(wzorce.length).toBeGreaterThan(20);
    fc.assert(
      fc.property(fc.constantFrom(...wzorce), kosztorysLosowy, (wzorzec, k) => {
        const dane = structuredClone(wzorzec);
        if (k && !('costs' in dane)) {
          dane.costs = {
            ...kosztorys(),
            prices: Object.fromEntries(
              k.ceny.map((c, i) => [
                `mat-${i}`,
                { amount: c.amount, includesVat: i % 2 === 0, date: c.date },
              ]),
            ),
            expenses: Array.from({ length: k.wydatki }, (_, i) => ({
              id: `wyd-wl-${i}`,
              date: '2027-01-01',
              stageId: 'stan-zero',
              kind: 'expense',
              amount: 100 + i,
              includesVat: true,
              description: `Wydatek ${i}`,
              photos: [],
            })),
          };
        }
        const w = migruj(dane);
        if (!w.ok) throw new Error(w.blad.komunikat);
        expect(w.wartosc.zastosowane).toEqual([16, 17, 18]);
        expect(w.wartosc.dane).toEqual({ ...dane, schemaVersion: 19 });
        expect(bledy(w.wartosc.dane)).toEqual([]);
      }),
      { numRuns: 150 },
    );
  });
});
