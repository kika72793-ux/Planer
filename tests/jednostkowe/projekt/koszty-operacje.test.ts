import { applyPatches } from 'immer';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import { zastosuj } from '@/projekt/operacje';
import {
  MAKS_BUDZETOW_ETAPOW,
  MAKS_CEN_UZYTKOWNIKA,
  MAKS_POZYCJI_WLASNYCH,
  MAKS_STAWEK_VAT,
  MAKS_WARIANTOW,
  MAKS_WYDATKOW,
  ProjektSchemat,
  type CenaUzytkownika,
  type Kosztorys,
  type PozycjaWlasna,
  type Projekt,
  type Wydatek,
} from '@/projekt/schemat';

// E17-01b (ADR-042): operacje kosztorysu — plan, ceny, VAT, warianty, budżety, fundament,
// pozycje własne i wydatki.

const CZAS = new Date('2026-11-11T12:00:00.000Z');

const cena = (nad: Partial<CenaUzytkownika> = {}): CenaUzytkownika => ({
  amount: 4599,
  includesVat: true,
  date: '2027-03-01',
  ...nad,
});

const pozycja = (nad: Partial<PozycjaWlasna> = {}): PozycjaWlasna => ({
  id: 'poz-1',
  name: 'Przyłącze wody',
  stageId: 'przylacza',
  unit: 'kpl',
  quantity: 1,
  unitPrice: 850_000,
  includesVat: true,
  ...nad,
});

const wydatek = (nad: Partial<Wydatek> = {}): Wydatek => ({
  id: 'wyd-1',
  date: '2027-05-12',
  stageId: 'stan-zero',
  kind: 'expense',
  amount: 123_456,
  includesVat: true,
  description: 'Beton na ławy',
  photos: ['zdj-abcdef123456'],
  ...nad,
});

const PLAN = { type: 'setCostPlan', plan: { priceSetId: 'ceny-pl', region: '14' } };

/** Wykonanie + cofnij (stan sprzed, `toEqual`) + ponów (stan po) + łatki odwrotne. */
function wykonajICofnij(p: Projekt, op: unknown): Projekt {
  const w = wykonaj(nowaHistoria(p), op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  const cofniety = cofnij(w.wartosc);
  expect(cofniety.projekt).toEqual(p);
  expect(ponow(cofniety).projekt).toEqual(w.wartosc.projekt);
  const z = zastosuj(p, op, CZAS);
  if (!z.ok) throw new Error('zastosuj');
  expect(applyPatches(z.wartosc.projekt, z.wartosc.latkiOdwrotne)).toEqual(p);
  return w.wartosc.projekt;
}

const odrzuc = (p: Projekt, op: unknown) => {
  const w = zastosuj(p, op, CZAS);
  if (w.ok) throw new Error('operacja przyjęta');
  return w.blad;
};

const koszty = (p: Projekt): Kosztorys => {
  if (!p.costs) throw new Error('brak kosztorysu');
  return p.costs;
};

/** Projekt demo z kosztorysem, ceną, stawką, wariantem, budżetem, pozycją i wydatkiem. */
function zKosztorysem(): Projekt {
  let p = wykonajICofnij(projektDemo(), PLAN);
  p = wykonajICofnij(p, { type: 'setPriceOverride', itemId: 'beton-c20', price: cena() });
  p = wykonajICofnij(p, { type: 'setVatRate', key: 'vat-podstawowa', rate: 2300 });
  p = wykonajICofnij(p, { type: 'setCostVariant', groupId: 'sciany', variantId: 'ceramika' });
  p = wykonajICofnij(p, { type: 'setStageBudget', stageId: 'stan-zero', amount: 8_000_000 });
  p = wykonajICofnij(p, { type: 'setCostItem', item: pozycja() });
  return wykonajICofnij(p, { type: 'setExpense', expense: wydatek({ itemId: 'poz-1' }) });
}

/** Wszystkie operacje kosztorysu poza `setCostPlan` — z poprawnymi danymi. */
const OPERACJE: Record<string, unknown> = {
  setPriceOverride: { type: 'setPriceOverride', itemId: 'beton-c20', price: cena() },
  setVatRate: { type: 'setVatRate', key: 'vat-podstawowa', rate: 800 },
  setCostVariant: { type: 'setCostVariant', groupId: 'sciany', variantId: 'beton' },
  setStageBudget: { type: 'setStageBudget', stageId: 'stan-zero', amount: 1 },
  setFoundationAssumptions: {
    type: 'setFoundationAssumptions',
    foundation: { footingWidth: 600, footingHeight: 300, wallHeight: 900 },
  },
  setCostItem: { type: 'setCostItem', item: pozycja() },
  removeCostItem: { type: 'removeCostItem', itemId: 'poz-1' },
  setExpense: { type: 'setExpense', expense: wydatek() },
  removeExpense: { type: 'removeExpense', expenseId: 'wyd-1' },
};

describe('setCostPlan (ADR-042)', () => {
  it('tworzy pusty kosztorys; zmienia cennik i region, zostawiając resztę', () => {
    const p = wykonajICofnij(projektDemo(), PLAN);
    expect(p.costs).toEqual({
      priceSetId: 'ceny-pl',
      region: '14',
      prices: {},
      vatRates: {},
      variants: {},
      budget: {},
      items: [],
      expenses: [],
    });
    const pelny = zKosztorysem();
    const q = wykonajICofnij(pelny, {
      type: 'setCostPlan',
      plan: { priceSetId: 'ceny-inne', region: 'PL' },
    });
    expect(q.costs).toEqual({ ...koszty(pelny), priceSetId: 'ceny-inne', region: 'PL' });
  });

  it('null usuwa cały kosztorys; cofnij przywraca go w całości (toEqual)', () => {
    const p = zKosztorysem();
    const bez = wykonajICofnij(p, { type: 'setCostPlan', plan: null });
    expect('costs' in bez).toBe(false);
    // null bez kosztorysu — przyjęte, bez zmiany danych (poza historią).
    const w = zastosuj(projektDemo(), { type: 'setCostPlan', plan: null }, CZAS);
    expect(w.ok && 'costs' in w.wartosc.projekt).toBe(false);
  });

  it('odrzucenie: region spoza listy, zły cennik, brak pola, nieznane pole', () => {
    const p = projektDemo();
    for (const plan of [
      { priceSetId: 'ceny-pl', region: '03' },
      { priceSetId: 'Ceny PL', region: 'PL' },
      { priceSetId: 'ceny-pl' },
      { priceSetId: 'ceny-pl', region: 'PL', currency: 'PLN' },
    ]) {
      expect(odrzuc(p, { type: 'setCostPlan', plan }).kod).toBe('niepoprawna-operacja');
    }
  });

  it('setConstructionPlan(null) nie zmienia kosztorysu (bez kaskady między costs a construction)', () => {
    let p = zKosztorysem();
    p = wykonajICofnij(p, {
      type: 'setConstructionPlan',
      plan: { processId: 'dom-jednorodzinny' },
    });
    const bez = wykonajICofnij(p, { type: 'setConstructionPlan', plan: null });
    expect(bez.costs).toEqual(p.costs);
    expect(bez.construction).toBeUndefined();
  });
});

describe('bez kosztorysu — „Najpierw utwórz kosztorys”', () => {
  it.each(Object.keys(OPERACJE))('%s odrzucona, projekt bez zmian', (nazwa) => {
    const p = projektDemo();
    expect(odrzuc(p, OPERACJE[nazwa])).toEqual({
      kod: 'brak-kosztorysu',
      komunikaty: ['Najpierw utwórz kosztorys'],
    });
    expect(p).toEqual(projektDemo());
  });
});

describe('rekordy: ceny, stawki VAT, warianty, budżety (ADR-042)', () => {
  it('ustawia, zastępuje i usuwa (null) klucz; cofnij przywraca', () => {
    let p = zKosztorysem();
    p = wykonajICofnij(p, {
      type: 'setPriceOverride',
      itemId: 'beton-c20',
      price: cena({ amount: 1 }),
    });
    p = wykonajICofnij(p, { type: 'setPriceOverride', itemId: 'stal', price: cena({ note: 'x' }) });
    expect(koszty(p).prices).toEqual({
      'beton-c20': cena({ amount: 1 }),
      stal: cena({ note: 'x' }),
    });
    p = wykonajICofnij(p, { type: 'setPriceOverride', itemId: 'beton-c20', price: null });
    expect(Object.keys(koszty(p).prices)).toEqual(['stal']);

    p = wykonajICofnij(p, { type: 'setVatRate', key: 'vat-obnizona-budownictwo', rate: 800 });
    p = wykonajICofnij(p, { type: 'setVatRate', key: 'vat-podstawowa', rate: null });
    expect(koszty(p).vatRates).toEqual({ 'vat-obnizona-budownictwo': 800 });

    p = wykonajICofnij(p, { type: 'setCostVariant', groupId: 'sciany', variantId: 'beton' });
    expect(koszty(p).variants).toEqual({ sciany: 'beton' });
    p = wykonajICofnij(p, { type: 'setCostVariant', groupId: 'sciany', variantId: null });
    expect(koszty(p).variants).toEqual({});

    p = wykonajICofnij(p, { type: 'setStageBudget', stageId: 'dach', amount: 0 });
    p = wykonajICofnij(p, { type: 'setStageBudget', stageId: 'stan-zero', amount: null });
    expect(koszty(p).budget).toEqual({ dach: 0 });
  });

  it('null dla nieistniejącego klucza — przyjęte, dane bez zmian', () => {
    const p = zKosztorysem();
    const q = wykonajICofnij(p, { type: 'setVatRate', key: 'vat-zero', rate: null });
    expect(q.costs).toEqual(p.costs);
  });

  it('klucz „constructor” to zwykły klucz rekordu (bez prototypu)', () => {
    let p = zKosztorysem();
    p = wykonajICofnij(p, { type: 'setStageBudget', stageId: 'constructor', amount: 5 });
    expect(Object.hasOwn(koszty(p).budget, 'constructor')).toBe(true);
    p = wykonajICofnij(p, { type: 'setStageBudget', stageId: 'constructor', amount: null });
    expect(Object.hasOwn(koszty(p).budget, 'constructor')).toBe(false);
  });

  it('odrzucenie: kwota ułamkowa i ponad 10¹¹, stawka 10 001, zły klucz, zła data ceny', () => {
    const p = zKosztorysem();
    for (const op of [
      { type: 'setPriceOverride', itemId: 'beton-c20', price: cena({ amount: 0.5 }) },
      { type: 'setPriceOverride', itemId: 'beton-c20', price: cena({ date: '2027-02-29' }) },
      { type: 'setStageBudget', stageId: 'dach', amount: 100_000_000_001 },
      { type: 'setVatRate', key: 'vat-podstawowa', rate: 10_001 },
      { type: 'setVatRate', key: 'Zły klucz', rate: 0 },
      { type: 'setCostVariant', groupId: 'sciany', variantId: 'Zły' },
    ]) {
      expect(odrzuc(p, op).kod).toBe('niepoprawna-operacja');
    }
  });

  it('limity: ceny 1000, stawki 10, warianty 50, budżety 50 — nowy klucz ponad limit odrzucony, zastąpienie przyjęte', () => {
    const p = zKosztorysem();
    const przypadki: [keyof Kosztorys, number, unknown, (k: string) => unknown][] = [
      [
        'prices',
        MAKS_CEN_UZYTKOWNIKA,
        cena(),
        (k) => ({ type: 'setPriceOverride', itemId: k, price: cena() }),
      ],
      ['vatRates', MAKS_STAWEK_VAT, 2300, (k) => ({ type: 'setVatRate', key: k, rate: 0 })],
      [
        'variants',
        MAKS_WARIANTOW,
        'w',
        (k) => ({ type: 'setCostVariant', groupId: k, variantId: 'w' }),
      ],
      [
        'budget',
        MAKS_BUDZETOW_ETAPOW,
        1,
        (k) => ({ type: 'setStageBudget', stageId: k, amount: 2 }),
      ],
    ];
    for (const [pole, maks, w, op] of przypadki) {
      const pelny: Projekt = {
        ...p,
        costs: {
          ...koszty(p),
          [pole]: Object.fromEntries(Array.from({ length: maks }, (_, i) => [`k-${i}`, w])),
        },
      };
      expect(ProjektSchemat.safeParse(pelny).success).toBe(true);
      const blad = odrzuc(pelny, op('nowy'));
      expect(blad.kod).toBe('niepoprawny-wynik');
      expect(blad.komunikaty).toEqual([`costs.${pole}: Najwyżej ${maks} wpisów`]);
      expect(zastosuj(pelny, op('k-0'), CZAS).ok).toBe(true);
    }
  });
});

describe('setFoundationAssumptions (ADR-042)', () => {
  it('ustawia, zastępuje, null — założenia z danych; cofnij przywraca', () => {
    let p = zKosztorysem();
    const f = { footingWidth: 600, footingHeight: 300, wallHeight: 900 };
    p = wykonajICofnij(p, { type: 'setFoundationAssumptions', foundation: f });
    expect(koszty(p).foundation).toEqual(f);
    p = wykonajICofnij(p, {
      type: 'setFoundationAssumptions',
      foundation: { ...f, wallHeight: 0 },
    });
    expect(koszty(p).foundation).toEqual({ ...f, wallHeight: 0 });
    p = wykonajICofnij(p, { type: 'setFoundationAssumptions', foundation: null });
    expect('foundation' in koszty(p)).toBe(false);
  });

  it('odrzucenie: ława 0, ułamek, ponad 10 m, brak pola', () => {
    const p = zKosztorysem();
    for (const foundation of [
      { footingWidth: 0, footingHeight: 300, wallHeight: 900 },
      { footingWidth: 600.5, footingHeight: 300, wallHeight: 900 },
      { footingWidth: 600, footingHeight: 300, wallHeight: 10_001 },
      { footingWidth: 600, footingHeight: 300 },
    ]) {
      expect(odrzuc(p, { type: 'setFoundationAssumptions', foundation }).kod).toBe(
        'niepoprawna-operacja',
      );
    }
  });
});

describe('pozycje własne (ADR-042)', () => {
  it('setCostItem: dodaje i zastępuje w miejscu listy', () => {
    let p = zKosztorysem();
    p = wykonajICofnij(p, { type: 'setCostItem', item: pozycja({ id: 'poz-2', unit: 'm2' }) });
    p = wykonajICofnij(p, { type: 'setCostItem', item: pozycja({ quantity: 5 }) });
    expect(koszty(p).items.map((x) => [x.id, x.quantity])).toEqual([
      ['poz-1', 5],
      ['poz-2', 1],
    ]);
  });

  it('removeCostItem: kaskada — wydatki tracą itemId; cofnij przywraca (toEqual)', () => {
    let p = zKosztorysem();
    p = wykonajICofnij(p, {
      type: 'setExpense',
      expense: wydatek({ id: 'wyd-2', itemId: 'poz-1' }),
    });
    p = wykonajICofnij(p, { type: 'setCostItem', item: pozycja({ id: 'poz-2' }) });
    p = wykonajICofnij(p, {
      type: 'setExpense',
      expense: wydatek({ id: 'wyd-3', itemId: 'poz-2' }),
    });
    const po = wykonajICofnij(p, { type: 'removeCostItem', itemId: 'poz-1' });
    expect(koszty(po).items.map((x) => x.id)).toEqual(['poz-2']);
    expect(koszty(po).expenses.map((w) => [w.id, w.itemId])).toEqual([
      ['wyd-1', undefined],
      ['wyd-2', undefined],
      ['wyd-3', 'poz-2'],
    ]);
    expect(koszty(po).expenses.every((w) => w.id === 'wyd-3' || !('itemId' in w))).toBe(true);
  });

  it('odrzucenie: nieznana pozycja, id zajęte przez wydatek lub obiekt, ułamkowa ilość, limit 200', () => {
    const p = zKosztorysem();
    expect(odrzuc(p, { type: 'removeCostItem', itemId: 'nie-ma' })).toEqual({
      kod: 'brak-w-kosztorysie',
      komunikaty: ['Nie ma pozycji „nie-ma”'],
    });
    expect(odrzuc(p, { type: 'setCostItem', item: pozycja({ id: 'wyd-1' }) }).kod).toBe(
      'niepoprawny-wynik',
    );
    const obiekt = p.objects[0]?.id ?? '';
    expect(odrzuc(p, { type: 'setCostItem', item: pozycja({ id: obiekt }) }).kod).toBe(
      'niepoprawny-wynik',
    );
    expect(odrzuc(p, { type: 'setCostItem', item: pozycja({ quantity: 1.5 }) }).kod).toBe(
      'niepoprawna-operacja',
    );
    const pelny: Projekt = {
      ...p,
      costs: {
        ...koszty(p),
        items: Array.from({ length: MAKS_POZYCJI_WLASNYCH }, (_, i) => pozycja({ id: `poz-${i}` })),
      },
    };
    expect(odrzuc(pelny, { type: 'setCostItem', item: pozycja({ id: 'poz-nowa' }) }).kod).toBe(
      'niepoprawny-wynik',
    );
    expect(zastosuj(pelny, { type: 'setCostItem', item: pozycja({ id: 'poz-0' }) }, CZAS).ok).toBe(
      true,
    );
  });
});

describe('wydatki (ADR-042)', () => {
  it('setExpense dodaje i zastępuje w miejscu; removeExpense usuwa (skany zostają w historii cofania)', () => {
    let p = zKosztorysem();
    p = wykonajICofnij(p, {
      type: 'setExpense',
      expense: wydatek({ id: 'wyd-2', kind: 'refund' }),
    });
    p = wykonajICofnij(p, { type: 'setExpense', expense: wydatek({ amount: 1 }) });
    expect(koszty(p).expenses.map((w) => [w.id, w.amount])).toEqual([
      ['wyd-1', 1],
      ['wyd-2', 123_456],
    ]);
    const po = wykonajICofnij(p, { type: 'removeExpense', expenseId: 'wyd-1' });
    expect(koszty(po).expenses.map((w) => w.id)).toEqual(['wyd-2']);
    expect(koszty(po).items).toEqual(koszty(p).items);
  });

  it('odrzucenie: nieznany wydatek, 5 zdjęć, kwota 0, opis 201 zn., powtórzone id z pozycją, limit 2000', () => {
    const p = zKosztorysem();
    expect(odrzuc(p, { type: 'removeExpense', expenseId: 'nie-ma' })).toEqual({
      kod: 'brak-w-kosztorysie',
      komunikaty: ['Nie ma wydatku „nie-ma”'],
    });
    const zdjecia = Array.from({ length: 5 }, (_, i) => `zdj-${String(i).padStart(12, '0')}`);
    for (const w of [
      wydatek({ photos: zdjecia }),
      wydatek({ amount: 0 }),
      wydatek({ description: 'a'.repeat(201) }),
      wydatek({ date: '2027-02-29' }),
    ]) {
      expect(odrzuc(p, { type: 'setExpense', expense: w }).kod).toBe('niepoprawna-operacja');
    }
    expect(odrzuc(p, { type: 'setExpense', expense: wydatek({ id: 'poz-1' }) }).kod).toBe(
      'niepoprawny-wynik',
    );
    const pelny: Projekt = {
      ...p,
      costs: {
        ...koszty(p),
        expenses: Array.from({ length: MAKS_WYDATKOW }, (_, i) => wydatek({ id: `wyd-${i}` })),
      },
    };
    expect(ProjektSchemat.safeParse(pelny).success).toBe(true);
    expect(odrzuc(pelny, { type: 'setExpense', expense: wydatek({ id: 'wyd-nowy' }) }).kod).toBe(
      'niepoprawny-wynik',
    );
    expect(
      zastosuj(pelny, { type: 'setExpense', expense: wydatek({ id: 'wyd-7' }) }, CZAS).ok,
    ).toBe(true);
  });

  it('wydatek z nieznanym etapem, krokiem i pozycją — przyjęty (ostrzeżenia w src/koszty)', () => {
    const p = zKosztorysem();
    wykonajICofnij(p, {
      type: 'setExpense',
      expense: wydatek({ id: 'wyd-9', stageId: 'nieznany', stepId: 'nieznany', itemId: 'nie-ma' }),
    });
  });
});

describe('batch kosztorysu', () => {
  it('batch [setCostPlan, setCostItem, setExpense] — jedna zmiana, jedno cofnij; błąd w środku nic nie zmienia', () => {
    const p = projektDemo();
    const ops = [PLAN, OPERACJE.setCostItem, OPERACJE.setExpense];
    const po = wykonajICofnij(p, { type: 'batch', ops });
    expect(koszty(po).items).toHaveLength(1);
    expect(koszty(po).expenses).toHaveLength(1);
    const blad = odrzuc(p, { type: 'batch', ops: [PLAN, OPERACJE.removeExpense] });
    expect(blad).toEqual({
      kod: 'brak-w-kosztorysie',
      komunikaty: ['Operacja 2: Nie ma wydatku „wyd-1”'],
    });
    expect(odrzuc(p, { type: 'batch', ops: [OPERACJE.setExpense, PLAN] }).kod).toBe(
      'brak-kosztorysu',
    );
  });
});

describe('wydajność: batch 200 × setExpense (ADR-042)', () => {
  it('< 100 ms (najlepszy z 3), łatki odwrotne = stan wyjściowy', () => {
    const p = zKosztorysem();
    const ops = Array.from({ length: 200 }, (_, i) => ({
      type: 'setExpense',
      expense: wydatek({ id: `wyd-b-${i}` }),
    }));
    let najlepszy = Infinity;
    let wynik: ReturnType<typeof zastosuj> | null = null;
    for (let k = 0; k < 3; k++) {
      const t = performance.now();
      wynik = zastosuj(p, { type: 'batch', ops }, CZAS);
      najlepszy = Math.min(najlepszy, performance.now() - t);
    }
    if (!wynik?.ok) throw new Error('batch');
    expect(koszty(wynik.wartosc.projekt).expenses).toHaveLength(201);
    expect(applyPatches(wynik.wartosc.projekt, wynik.wartosc.latkiOdwrotne)).toEqual(p);
    expect(najlepszy).toBeLessThan(100);
  });
});

describe('własność: losowe ciągi operacji kosztorysu (E17-01b)', () => {
  const idPozycji = fc.constantFrom('poz-1', 'poz-2', 'poz-3');
  const idWydatku = fc.constantFrom('wyd-1', 'wyd-2', 'wyd-3', 'poz-3');
  const klucz = fc.constantFrom('a', 'b', 'c', 'constructor');
  const dzien = fc
    .integer({ min: 0, max: 1500 })
    .map((n) => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10));
  const kwota = fc.oneof(
    fc.integer({ min: 0, max: 100_000_000_000 }),
    fc.constantFrom(-1, 0.5, 100_000_000_001),
  );
  const operacja = fc.oneof(
    fc.record({
      type: fc.constant('setCostPlan'),
      plan: fc.option(
        fc.record({
          priceSetId: fc.constant('ceny-pl'),
          region: fc.constantFrom('PL', '14', '03'),
        }),
        { nil: null },
      ),
    }),
    fc.record({
      type: fc.constant('setPriceOverride'),
      itemId: klucz,
      price: fc.option(fc.record({ amount: kwota, includesVat: fc.boolean(), date: dzien }), {
        nil: null,
      }),
    }),
    fc.record({
      type: fc.constant('setVatRate'),
      key: klucz,
      rate: fc.option(fc.integer({ min: -1, max: 10_001 }), { nil: null }),
    }),
    fc.record({
      type: fc.constant('setCostVariant'),
      groupId: klucz,
      variantId: fc.option(klucz, { nil: null }),
    }),
    fc.record({
      type: fc.constant('setStageBudget'),
      stageId: klucz,
      amount: fc.option(kwota, { nil: null }),
    }),
    fc.record({
      type: fc.constant('setFoundationAssumptions'),
      foundation: fc.option(
        fc.record({
          footingWidth: fc.integer({ min: 0, max: 2000 }),
          footingHeight: fc.integer({ min: 1, max: 2000 }),
          wallHeight: fc.integer({ min: 0, max: 2000 }),
        }),
        { nil: null },
      ),
    }),
    fc.record({
      type: fc.constant('setCostItem'),
      item: fc.record({
        id: idPozycji,
        name: fc.constantFrom('Przyłącze', ' '),
        stageId: fc.constant('przylacza'),
        unit: fc.constantFrom('m', 'm2', 'kpl'),
        quantity: fc.integer({ min: 0, max: 1_000_000 }),
        unitPrice: kwota,
        includesVat: fc.boolean(),
      }),
    }),
    fc.record({ type: fc.constant('removeCostItem'), itemId: idPozycji }),
    fc.record({
      type: fc.constant('setExpense'),
      expense: fc.record(
        {
          id: idWydatku,
          date: dzien,
          stageId: fc.constant('stan-zero'),
          kind: fc.constantFrom('expense', 'refund'),
          amount: kwota,
          includesVat: fc.boolean(),
          description: fc.constantFrom('Beton', ''),
          itemId: idPozycji,
          photos: fc.constant([] as string[]),
        },
        {
          requiredKeys: [
            'id',
            'date',
            'stageId',
            'kind',
            'amount',
            'includesVat',
            'description',
            'photos',
          ],
        },
      ),
    }),
    fc.record({ type: fc.constant('removeExpense'), expenseId: idWydatku }),
    fc.record({
      type: fc.constant('setConstructionPlan'),
      plan: fc.option(fc.record({ processId: fc.constant('dom-jednorodzinny') }), { nil: null }),
    }),
  );

  it('każda udana — cofnij daje stan sprzed, ponów stan po, wynik poprawny; odrzucona nic nie zmienia; cofnięcie wszystkiego = start', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.array(fc.oneof(operacja, fc.array(operacja, { minLength: 1, maxLength: 4 })), {
          minLength: 1,
          maxLength: 15,
        }),
        (zKosztorysemNaStart, lista) => {
          const start = zKosztorysemNaStart ? zKosztorysem() : projektDemo();
          let stan = nowaHistoria(start);
          for (const x of lista) {
            const op = Array.isArray(x) ? { type: 'batch', ops: x } : x;
            const przed = stan.projekt;
            const w = wykonaj(stan, op, CZAS);
            if (!w.ok) {
              expect(stan.projekt).toBe(przed);
              continue;
            }
            expect(ProjektSchemat.safeParse(w.wartosc.projekt).success).toBe(true);
            const cofniety = cofnij(w.wartosc);
            expect(cofniety.projekt).toEqual(przed);
            expect(ponow(cofniety).projekt).toEqual(w.wartosc.projekt);
            stan = w.wartosc;
          }
          while (stan.cofnij.length > 0) stan = cofnij(stan);
          expect(stan.projekt).toEqual(start);
        },
      ),
      { numRuns: 200 },
    );
  });
});
