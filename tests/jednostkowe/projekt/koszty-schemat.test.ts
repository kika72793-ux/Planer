import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import {
  CenaUzytkownikaSchemat,
  KosztorysSchemat,
  MAKS_BUDZETOW_ETAPOW,
  MAKS_CEN_UZYTKOWNIKA,
  MAKS_ILOSCI,
  MAKS_KWOTY_GR,
  MAKS_POZYCJI_WLASNYCH,
  MAKS_STAWEK_VAT,
  MAKS_STAWKI_BP,
  MAKS_WARIANTOW,
  MAKS_WYDATKOW,
  MAKS_ZDJEC_WYDATKU,
  opiszBledy,
  PozycjaWlasnaSchemat,
  ProjektSchemat,
  REGIONY_KOSZTORYSU,
  WydatekSchemat,
  ZalozeniaFundamentuSchemat,
  type CenaUzytkownika,
  type Kosztorys,
  type PozycjaWlasna,
  type Wydatek,
} from '@/projekt/schemat';

// E17-01a (ADR-042): kosztorys i wydatki w projekcie — schemat 16.

type Schemat = { safeParse: (x: unknown) => { success: boolean; error?: unknown } };
const bledy = (schemat: Schemat, x: unknown): string[] => {
  const w = schemat.safeParse(x);
  return w.success ? [] : opiszBledy(w.error as Parameters<typeof opiszBledy>[0]);
};
const przyjety = (schemat: Schemat, x: unknown) => expect(bledy(schemat, x)).toEqual([]);
const odrzucony = (schemat: Schemat, x: unknown) => expect(bledy(schemat, x)).not.toEqual([]);

const cena = (nad: Partial<CenaUzytkownika> = {}): CenaUzytkownika => ({
  amount: 4599,
  includesVat: true,
  date: '2027-03-01',
  source: 'Oferta hurtowni',
  note: 'Cena z transportem',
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
  vatKey: 'vat-podstawowa',
  ...nad,
});

const wydatek = (nad: Partial<Wydatek> = {}): Wydatek => ({
  id: 'wyd-1',
  date: '2027-05-12',
  stageId: 'stan-zero',
  stepId: 'fundamenty',
  kind: 'expense',
  amount: 1_234_56,
  includesVat: true,
  vatKey: 'vat-obnizona-budownictwo',
  description: 'Beton na ławy',
  payee: 'Betoniarnia',
  itemId: 'poz-1',
  document: { kind: 'invoice', number: 'FV 12/2027' },
  photos: ['zdj-abcdef123456'],
  ...nad,
});

const kosztorys = (nad: Partial<Kosztorys> = {}): Kosztorys => ({
  priceSetId: 'ceny-pl',
  region: '14',
  prices: { 'beton-c20': cena() },
  vatRates: { 'vat-podstawowa': 2300, 'vat-obnizona-budownictwo': 800 },
  variants: { 'sciany-zewnetrzne': 'ceramika' },
  budget: { 'stan-zero': 8_000_000 },
  foundation: { footingWidth: 600, footingHeight: 300, wallHeight: 900 },
  items: [pozycja()],
  expenses: [wydatek()],
  ...nad,
});

const zdjecie = (i: number) => `zdj-${String(i).padStart(12, '0')}`;
const rekord = <T>(n: number, w: T) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`k-${i}`, w]));

describe('schemat 16 — kosztorys (E17-01a, ADR-042)', () => {
  it('pełny kosztorys i minimalny (puste listy, bez założeń) są poprawne; projekt z costs też', () => {
    przyjety(KosztorysSchemat, kosztorys());
    const pusty: Kosztorys = {
      priceSetId: 'ceny-pl',
      region: 'PL',
      prices: {},
      vatRates: {},
      variants: {},
      budget: {},
      items: [],
      expenses: [],
    };
    przyjety(KosztorysSchemat, pusty);
    przyjety(ProjektSchemat, { ...projektDemo(), costs: kosztorys() });
    przyjety(ProjektSchemat, { ...projektDemo(), costs: pusty });
  });

  it('nieznane pola odrzucone (strictObject) na każdym poziomie', () => {
    odrzucony(KosztorysSchemat, { ...kosztorys(), currency: 'PLN' });
    odrzucony(CenaUzytkownikaSchemat, { ...cena(), vat: 1 });
    odrzucony(PozycjaWlasnaSchemat, { ...pozycja(), x: 1 });
    odrzucony(WydatekSchemat, { ...wydatek(), x: 1 });
    odrzucony(WydatekSchemat, wydatek({ document: { kind: 'invoice', x: 1 } as never }));
    odrzucony(ZalozeniaFundamentuSchemat, {
      footingWidth: 1,
      footingHeight: 1,
      wallHeight: 0,
      x: 1,
    });
  });

  it('kwota: 0 i 10¹¹ gr przyjęte; 10¹¹ + 1, ułamek 0,5 i ujemna odrzucone', () => {
    expect(MAKS_KWOTY_GR).toBe(100_000_000_000);
    for (const amount of [0, MAKS_KWOTY_GR]) {
      przyjety(CenaUzytkownikaSchemat, cena({ amount }));
      przyjety(PozycjaWlasnaSchemat, pozycja({ unitPrice: amount }));
      przyjety(KosztorysSchemat, kosztorys({ budget: { 'stan-zero': amount } }));
    }
    for (const amount of [MAKS_KWOTY_GR + 1, 0.5, 100.5, -1]) {
      odrzucony(CenaUzytkownikaSchemat, cena({ amount }));
      odrzucony(PozycjaWlasnaSchemat, pozycja({ unitPrice: amount }));
      odrzucony(WydatekSchemat, wydatek({ amount }));
      odrzucony(KosztorysSchemat, kosztorys({ budget: { 'stan-zero': amount } }));
    }
  });

  it('wydatek: kwota > 0 (1 gr przyjęty, 0 odrzucone), zwrot też dodatni', () => {
    przyjety(WydatekSchemat, wydatek({ amount: 1 }));
    przyjety(WydatekSchemat, wydatek({ amount: MAKS_KWOTY_GR, kind: 'refund' }));
    odrzucony(WydatekSchemat, wydatek({ amount: 0 }));
    odrzucony(WydatekSchemat, wydatek({ kind: 'payment' as never }));
  });

  it('ilość: całkowita 0…10¹⁵; ułamkowa, ujemna i 10¹⁵ + 1 odrzucone', () => {
    expect(MAKS_ILOSCI).toBe(1e15);
    for (const quantity of [0, 1, MAKS_ILOSCI])
      przyjety(PozycjaWlasnaSchemat, pozycja({ quantity }));
    for (const quantity of [0.5, 1.25, -1, MAKS_ILOSCI + 1]) {
      odrzucony(PozycjaWlasnaSchemat, pozycja({ quantity }));
    }
    for (const unit of ['m', 'm2', 'm3', 'szt', 'kpl'] as const) {
      przyjety(PozycjaWlasnaSchemat, pozycja({ unit }));
    }
    odrzucony(PozycjaWlasnaSchemat, pozycja({ unit: 'kg' as never }));
  });

  it('stawka VAT: 0 i 10 000 pkt bazowych przyjęte; 10 001, −1 i 12,5 odrzucone', () => {
    expect(MAKS_STAWKI_BP).toBe(10_000);
    for (const st of [0, 1250, MAKS_STAWKI_BP]) {
      przyjety(KosztorysSchemat, kosztorys({ vatRates: { 'vat-podstawowa': st } }));
    }
    for (const st of [MAKS_STAWKI_BP + 1, -1, 12.5]) {
      odrzucony(KosztorysSchemat, kosztorys({ vatRates: { 'vat-podstawowa': st } }));
    }
  });

  it('wydatki: 2000 przyjęte, 2001 odrzucone', () => {
    const wydatki = (n: number) => Array.from({ length: n }, (_, i) => wydatek({ id: `wyd-${i}` }));
    expect(MAKS_WYDATKOW).toBe(2000);
    przyjety(KosztorysSchemat, kosztorys({ expenses: wydatki(MAKS_WYDATKOW) }));
    odrzucony(KosztorysSchemat, kosztorys({ expenses: wydatki(MAKS_WYDATKOW + 1) }));
  });

  it('pozycje własne: 200 przyjęte, 201 odrzucone', () => {
    const pozycje = (n: number) => Array.from({ length: n }, (_, i) => pozycja({ id: `poz-${i}` }));
    expect(MAKS_POZYCJI_WLASNYCH).toBe(200);
    przyjety(KosztorysSchemat, kosztorys({ items: pozycje(MAKS_POZYCJI_WLASNYCH) }));
    odrzucony(KosztorysSchemat, kosztorys({ items: pozycje(MAKS_POZYCJI_WLASNYCH + 1) }));
  });

  it('limity rekordów: ceny 1000, stawki 10, warianty 50, budżety 50 (o jeden więcej — odrzucone)', () => {
    const przypadki: [keyof Kosztorys, number, unknown][] = [
      ['prices', MAKS_CEN_UZYTKOWNIKA, cena()],
      ['vatRates', MAKS_STAWEK_VAT, 2300],
      ['variants', MAKS_WARIANTOW, 'wariant-a'],
      ['budget', MAKS_BUDZETOW_ETAPOW, 100],
    ];
    expect(przypadki.map(([, n]) => n)).toEqual([1000, 10, 50, 50]);
    for (const [pole, n, w] of przypadki) {
      przyjety(KosztorysSchemat, { ...kosztorys(), [pole]: rekord(n, w) });
      expect(bledy(KosztorysSchemat, { ...kosztorys(), [pole]: rekord(n + 1, w) })).toEqual([
        `${pole}: Najwyżej ${n} wpisów`,
      ]);
    }
    odrzucony(KosztorysSchemat, kosztorys({ prices: { 'Zły klucz': cena() } }));
    odrzucony(KosztorysSchemat, kosztorys({ variants: { grupa: 'Zły wariant' } }));
  });

  it('zdjęcia wydatku: 4 przyjęte, 5 odrzucone; powtórzone i złe id odrzucone', () => {
    expect(MAKS_ZDJEC_WYDATKU).toBe(4);
    const zdjecia = (n: number) => Array.from({ length: n }, (_, i) => zdjecie(i));
    przyjety(WydatekSchemat, wydatek({ photos: zdjecia(4) }));
    przyjety(WydatekSchemat, wydatek({ photos: [] }));
    odrzucony(WydatekSchemat, wydatek({ photos: zdjecia(5) }));
    expect(bledy(WydatekSchemat, wydatek({ photos: [zdjecie(1), zdjecie(1)] }))).toEqual([
      'photos: Powtórzone zdjęcie',
    ]);
    odrzucony(WydatekSchemat, wydatek({ photos: ['zdjecie.jpg'] }));
  });

  it('id wydatków i pozycji własnych unikalne we wspólnej przestrzeni (także z obiektami)', () => {
    const demo = projektDemo();
    const zIdem = (c: Kosztorys) => bledy(ProjektSchemat, { ...demo, costs: c });
    expect(
      zIdem(kosztorys({ expenses: [wydatek({ id: 'wyd-1' }), wydatek({ id: 'wyd-1' })] })),
    ).toEqual(['costs.expenses[1].id: Powtórzony identyfikator „wyd-1”']);
    expect(zIdem(kosztorys({ items: [pozycja({ id: 'p' }), pozycja({ id: 'p' })] }))).toEqual([
      'costs.items[1].id: Powtórzony identyfikator „p”',
    ]);
    expect(
      zIdem(kosztorys({ items: [pozycja({ id: 'x' })], expenses: [wydatek({ id: 'x' })] })),
    ).toEqual(['costs.expenses[0].id: Powtórzony identyfikator „x”']);
    const obiekt = demo.objects[0]?.id ?? '';
    expect(zIdem(kosztorys({ items: [], expenses: [wydatek({ id: obiekt })] }))).toEqual([
      `costs.expenses[0].id: Powtórzony identyfikator „${obiekt}”`,
    ]);
  });

  it('daty: z.iso.date — 2027-02-29 odrzucona, 2028-02-29 przyjęta, czas i zły format odrzucone', () => {
    przyjety(WydatekSchemat, wydatek({ date: '2028-02-29' }));
    for (const date of ['2027-02-29', '2027-13-01', '2027-5-1', '2027-05-12T10:00:00Z', '']) {
      odrzucony(WydatekSchemat, wydatek({ date }));
      odrzucony(CenaUzytkownikaSchemat, cena({ date }));
    }
  });

  it('opis wydatku 1…200 znaków (201 i sam biały znak odrzucone); inne długości tekstów', () => {
    przyjety(WydatekSchemat, wydatek({ description: 'a'.repeat(200) }));
    przyjety(WydatekSchemat, wydatek({ description: 'a' }));
    for (const description of ['a'.repeat(201), '', '   ']) {
      odrzucony(WydatekSchemat, wydatek({ description }));
    }
    przyjety(WydatekSchemat, wydatek({ payee: 'p'.repeat(120) }));
    odrzucony(WydatekSchemat, wydatek({ payee: 'p'.repeat(121) }));
    przyjety(WydatekSchemat, wydatek({ document: { kind: 'receipt', number: 'n'.repeat(60) } }));
    odrzucony(WydatekSchemat, wydatek({ document: { kind: 'receipt', number: 'n'.repeat(61) } }));
    przyjety(WydatekSchemat, wydatek({ document: { kind: 'other' } }));
    odrzucony(WydatekSchemat, wydatek({ document: { kind: 'bill' as never } }));
    przyjety(PozycjaWlasnaSchemat, pozycja({ name: 'n'.repeat(120) }));
    odrzucony(PozycjaWlasnaSchemat, pozycja({ name: 'n'.repeat(121) }));
    odrzucony(PozycjaWlasnaSchemat, pozycja({ name: ' ' }));
    przyjety(CenaUzytkownikaSchemat, cena({ source: 's'.repeat(200), note: 'n'.repeat(500) }));
    odrzucony(CenaUzytkownikaSchemat, cena({ source: 's'.repeat(201) }));
    odrzucony(CenaUzytkownikaSchemat, cena({ note: 'n'.repeat(501) }));
  });

  it('region: PL i 16 województw (02…32, parzyste); spoza listy odrzucony', () => {
    expect(REGIONY_KOSZTORYSU).toEqual([
      'PL',
      '02',
      '04',
      '06',
      '08',
      '10',
      '12',
      '14',
      '16',
      '18',
      '20',
      '22',
      '24',
      '26',
      '28',
      '30',
      '32',
    ]);
    for (const region of REGIONY_KOSZTORYSU) przyjety(KosztorysSchemat, kosztorys({ region }));
    for (const region of ['01', '03', '00', '34', 'pl', 'PL-14', 14]) {
      odrzucony(KosztorysSchemat, kosztorys({ region: region as never }));
    }
  });

  it('założenia fundamentu: całkowite mm, ława > 0, ściana ≥ 0, najwyżej 10 m', () => {
    const f = { footingWidth: 600, footingHeight: 300, wallHeight: 0 };
    przyjety(ZalozeniaFundamentuSchemat, f);
    przyjety(ZalozeniaFundamentuSchemat, {
      footingWidth: 10_000,
      footingHeight: 10_000,
      wallHeight: 10_000,
    });
    for (const zle of [
      { ...f, footingWidth: 0 },
      { ...f, footingHeight: 0 },
      { ...f, wallHeight: -1 },
      { ...f, footingWidth: 600.5 },
      { ...f, wallHeight: 10_001 },
    ]) {
      odrzucony(ZalozeniaFundamentuSchemat, zle);
    }
  });

  it('nieznany etap, krok, pozycja cennika, wariant czy itemId nie są błędem schematu (ostrzeżenia w src/koszty)', () => {
    przyjety(ProjektSchemat, {
      ...projektDemo(),
      costs: kosztorys({
        prices: { 'nie-ma-takiej-pozycji': cena() },
        variants: { 'nieznana-grupa': 'nieznany-wariant' },
        budget: { 'nieznany-etap': 1 },
        items: [],
        expenses: [
          wydatek({
            stageId: 'nieznany-etap',
            stepId: 'nieznany-krok',
            itemId: 'nieznana-pozycja',
          }),
          wydatek({ id: 'wyd-2', includesVat: false, vatKey: undefined }),
        ],
      }),
    });
  });

  it('własność: losowy poprawny kosztorys przechodzi schemat projektu', () => {
    const id = fc.stringMatching(/^[a-z][a-z0-9-]{0,20}$/);
    const kwota = fc.integer({ min: 0, max: MAKS_KWOTY_GR });
    const dzien = fc
      .date({
        min: new Date('2000-01-01T00:00:00Z'),
        max: new Date('2099-12-31T00:00:00Z'),
        noInvalidDate: true,
      })
      .map((d) => d.toISOString().slice(0, 10));
    const arbWydatek = fc.record({
      date: dzien,
      stageId: id,
      kind: fc.constantFrom('expense' as const, 'refund' as const),
      amount: fc.integer({ min: 1, max: MAKS_KWOTY_GR }),
      includesVat: fc.boolean(),
      description: fc.string({ minLength: 1, maxLength: 199 }).map((s) => `x${s}`.slice(0, 200)),
      photos: fc.uniqueArray(fc.integer({ min: 0, max: 999 }).map(zdjecie), { maxLength: 4 }),
    });
    const arbPozycja = fc.record({
      name: fc.string({ maxLength: 119 }).map((s) => `p${s}`.slice(0, 120)),
      stageId: id,
      unit: fc.constantFrom(
        'm' as const,
        'm2' as const,
        'm3' as const,
        'szt' as const,
        'kpl' as const,
      ),
      quantity: fc.integer({ min: 0, max: MAKS_ILOSCI }),
      unitPrice: kwota,
      includesVat: fc.boolean(),
    });
    const arbKosztorys = fc.record({
      region: fc.constantFrom(...REGIONY_KOSZTORYSU),
      vatRates: fc.dictionary(id, fc.integer({ min: 0, max: MAKS_STAWKI_BP }), { maxKeys: 10 }),
      budget: fc.dictionary(id, kwota, { maxKeys: 20 }),
      prices: fc.dictionary(
        id,
        fc.record({ amount: kwota, includesVat: fc.boolean(), date: dzien }),
        { maxKeys: 20 },
      ),
      items: fc.array(arbPozycja, { maxLength: 10 }),
      expenses: fc.array(arbWydatek, { maxLength: 20 }),
    });
    fc.assert(
      fc.property(arbKosztorys, (k) => {
        const costs: Kosztorys = {
          priceSetId: 'ceny-pl',
          region: k.region,
          prices: k.prices,
          vatRates: k.vatRates,
          variants: {},
          budget: k.budget,
          items: k.items.map((p, i) => ({ ...p, id: `poz-${i}` })),
          expenses: k.expenses.map((w, i) => ({ ...w, id: `wyd-${i}` })),
        };
        const w = bledy(ProjektSchemat, { ...projektDemo(), costs });
        expect(w).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});
