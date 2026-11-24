import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  csvFinansow,
  harmonogramRzeczowoFinansowy,
  kompletnoscTranszy,
  propozycjaTransz,
  rataInformacyjna,
  wplywZmian,
} from '@/koszty/finanse';
import type { Kosztorys } from '@/koszty/kosztorys';
import type { Projekt, Transza, Wydatek, ZmianaZakresu } from '@/projekt/schemat';
import { najlepszyCzasMs } from '../../pomocnicze/czas';

const MAKS = Number.MAX_SAFE_INTEGER;
const pustyKosztorys = { pozycje: [], etapy: [] } as unknown as Kosztorys;
const wydatek = (id: string, o: Partial<Wydatek> = {}): Wydatek => ({
  id,
  date: '2028-01-01',
  stageId: 'e1',
  kind: 'expense',
  amount: 100,
  includesVat: true,
  description: id,
  photos: [],
  ...o,
});
const transza = (id: string, o: Partial<Transza> = {}): Transza => ({
  id,
  name: id,
  stages: ['e1'],
  amount: 1000,
  ...o,
});
const costs = (o: Partial<NonNullable<Projekt['costs']>>): Pick<Projekt, 'costs'> => ({
  costs: {
    priceSetId: 'x',
    region: '14',
    prices: {},
    vatRates: {},
    variants: {},
    budget: {},
    items: [],
    expenses: [],
    ...o,
  } as NonNullable<Projekt['costs']>,
});
const zmiana = (id: string, delta: number, o: Partial<ZmianaZakresu> = {}): ZmianaZakresu => ({
  id,
  date: '2028-01-01',
  kind: 'scope',
  title: id,
  delta,
  status: 'accepted',
  ...o,
});

describe('harmonogramRzeczowoFinansowy', () => {
  it('bez transz — pusta lista', () => {
    expect(
      harmonogramRzeczowoFinansowy(pustyKosztorys, { etapy: [] }, null, costs({}), '2028-01-01'),
    ).toEqual([]);
  });

  it('etap bez planu trafia do etapyBezPlanu; bez żadnego planu planKosztuGr = null', () => {
    const p = costs({ tranches: [transza('a', { stages: ['e1', 'e2'] }), transza('b')] });
    const budz = {
      etapy: [{ etap: 'e1', plan: { kwotaGr: 500, zrodlo: 'reczny' as const } }],
    } as never;
    const [a, b] = harmonogramRzeczowoFinansowy(pustyKosztorys, budz, null, p, '2028-01-01');
    expect([a?.planKosztuGr, a?.etapyBezPlanu]).toEqual([500, ['e2']]);
    expect([b?.planKosztuGr, b?.etapyBezPlanu]).toEqual([500, []]);
    const c = harmonogramRzeczowoFinansowy(pustyKosztorys, { etapy: [] }, null, p, '2028-01-01');
    expect(c[0]?.planKosztuGr).toBeNull();
    expect(c[0]?.etapyBezPlanu).toEqual(['e1', 'e2']);
  });

  it('data planu: najpóźniejszy koniec etapów z harmonogramu, potem planOn', () => {
    const p = costs({ tranches: [transza('a', { stages: ['e1', 'e2'], planOn: '2030-01-01' })] });
    const harm = {
      etapy: [
        { id: 'e1', plan: { start: '2028-01-01', koniec: '2028-05-01' } },
        { id: 'e2', plan: { start: '2028-02-01', koniec: '2028-04-01' } },
      ],
    };
    const [w] = harmonogramRzeczowoFinansowy(pustyKosztorys, { etapy: [] }, harm, p, '2028-01-01');
    expect([w?.dataPlanu, w?.zrodloDaty]).toEqual(['2028-05-01', 'harmonogram']);
    const bez = { etapy: [{ id: 'e1', plan: null }] };
    const [x] = harmonogramRzeczowoFinansowy(pustyKosztorys, { etapy: [] }, bez, p, '2028-01-01');
    expect([x?.dataPlanu, x?.zrodloDaty]).toEqual(['2030-01-01', 'plan-transzy']);
  });

  it('wydatki do dnia: granica włącznie, zwrot odejmowany, netto z VAT, netto bez stawki = niepełny', () => {
    const p = costs({
      vatRates: { v: 2300 },
      tranches: [transza('a')],
      expenses: [
        wydatek('1', { date: '2028-02-01', amount: 1000 }),
        wydatek('2', { date: '2028-02-02', amount: 1000 }),
        wydatek('3', { date: '2028-01-01', kind: 'refund', amount: 50 }),
        wydatek('4', { amount: 1000, includesVat: false, vatKey: 'v' }),
        wydatek('5', { stageId: 'inny', amount: 7 }),
      ],
    });
    const [w] = harmonogramRzeczowoFinansowy(pustyKosztorys, { etapy: [] }, null, p, '2028-02-01');
    expect(w?.wydatkiDoDniaGr).toBe(1000 - 50 + 1230);
    expect(w?.roznicaGr).toBe(1000 - 50 + 1230 - 1000);
    expect(w?.niepelny).toBe(false);
    const q = costs({
      tranches: [transza('a')],
      expenses: [wydatek('1', { includesVat: false, vatKey: 'nieznana', amount: 10 })],
    });
    const [n] = harmonogramRzeczowoFinansowy(pustyKosztorys, { etapy: [] }, null, q, '2028-02-01');
    expect([n?.wydatkiDoDniaGr, n?.niepelny]).toEqual([10, true]);
  });

  it('sumy poza ±(2⁵³−1) ograniczone i oznaczone', () => {
    const p = costs({
      tranches: [transza('a', { stages: ['e1', 'e2'] })],
      expenses: [wydatek('1', { amount: MAKS }), wydatek('2', { stageId: 'e2', amount: MAKS })],
    });
    const budz = {
      etapy: ['e1', 'e2'].map((etap) => ({ etap, plan: { kwotaGr: MAKS, zrodlo: 'reczny' } })),
    } as never;
    const [w] = harmonogramRzeczowoFinansowy(pustyKosztorys, budz, null, p, '2028-02-01');
    expect([w?.planKosztuGr, w?.wydatkiDoDniaGr, w?.niepelny]).toEqual([MAKS, MAKS, true]);
    const z = costs({
      tranches: [transza('a', { stages: ['e1', 'e2'] })],
      expenses: [
        wydatek('1', { kind: 'refund', amount: MAKS }),
        wydatek('2', { stageId: 'e2', kind: 'refund', amount: MAKS }),
      ],
    });
    const [m] = harmonogramRzeczowoFinansowy(pustyKosztorys, { etapy: [] }, null, z, '2028-02-01');
    expect(m?.wydatkiDoDniaGr).toBe(-MAKS);
  });

  it('50 transz × 2000 wydatków < 10 ms', () => {
    const wydatki = Array.from({ length: 2000 }, (_, i) =>
      wydatek(`w${i}`, { stageId: `e${i % 20}`, date: '2028-01-01' }),
    );
    const tr = Array.from({ length: 50 }, (_, i) =>
      transza(`t${i}`, { stages: Array.from({ length: 20 }, (_, j) => `e${j}`) }),
    );
    const p = costs({ tranches: tr, expenses: wydatki });
    let w = harmonogramRzeczowoFinansowy(pustyKosztorys, { etapy: [] }, null, p, '2028-02-01');
    let k = tr.map((t) => kompletnoscTranszy(t, p as Projekt, null));
    const czas = najlepszyCzasMs(() => {
      w = harmonogramRzeczowoFinansowy(pustyKosztorys, { etapy: [] }, null, p, '2028-02-01');
      k = tr.map((t) => kompletnoscTranszy(t, p as Projekt, null));
    });
    expect(czas).toBeLessThan(10);
    expect(w).toHaveLength(50);
    expect(k).toHaveLength(50);
  });
});

describe('kompletnoscTranszy', () => {
  const baza = (o: Partial<Projekt> = {}): Projekt => ({ ...costs({}), ...o }) as Projekt;

  it('transza bez wymagań i dowodów jest kompletna', () => {
    expect(kompletnoscTranszy(transza('a'), baza(), null)).toEqual({
      brakuje: { faktury: 0, zdjecia: 0, wpisy: 0, punkty: [] },
      usuniete: [],
      komplet: true,
    });
  });

  it('faktura = wydatek z document.kind invoice; zwrot z fakturą też; inne dokumenty nie', () => {
    const p = baza(
      costs({
        expenses: [
          wydatek('f1', { document: { kind: 'invoice' } }),
          wydatek('f2', { kind: 'refund', document: { kind: 'invoice', number: '1' } }),
          wydatek('p1', { document: { kind: 'receipt' } }),
          wydatek('n1'),
        ],
      }),
    );
    const t = transza('a', {
      required: { invoices: 3 },
      evidence: { expenses: ['f1', 'f2', 'p1', 'n1', 'zniknal'] },
    });
    const w = kompletnoscTranszy(t, p, null);
    expect(w.brakuje.faktury).toBe(1);
    expect(w.usuniete).toEqual(['zniknal']);
    expect(w.komplet).toBe(false);
  });

  it('usunięty dowód nie liczy się do wymagań, nawet gdy wymagań nie ma — komplet = false', () => {
    const t = transza('a', { evidence: { expenses: ['x'], journal: ['y'], photos: ['zdj-1'] } });
    const w = kompletnoscTranszy(t, baza(), null);
    expect(w.usuniete).toEqual(['x', 'zdj-1', 'y']);
    expect(w.brakuje).toEqual({ faktury: 0, zdjecia: 0, wpisy: 0, punkty: [] });
    expect(w.komplet).toBe(false);
  });

  it('zdjęcia i wpisy: istnieją, gdy użyte w projekcie', () => {
    const p = baza({
      ...costs({
        expenses: [wydatek('e', { photos: ['zdj-a'] })],
        changes: [zmiana('z', 5, { photos: ['zdj-z'] })],
      }),
      construction: {
        processId: 'p',
        steps: {},
        journal: [
          {
            id: 'wpis-1',
            date: '2028-01-01',
            stageId: 'e1',
            kind: 'note',
            text: 't',
            photos: ['zdj-j'],
          },
        ],
      },
      checks: {
        state: { a: { photos: ['zdj-c'] }, b: { coveredPhotos: ['zdj-p'], status: 'done' } },
        custom: [],
      },
    } as never);
    const t = transza('a', {
      required: { photos: 6, journal: 2 },
      evidence: {
        photos: ['zdj-a', 'zdj-z', 'zdj-j', 'zdj-c', 'zdj-p', 'zdj-brak'],
        journal: ['wpis-1', 'wpis-2'],
      },
    });
    const w = kompletnoscTranszy(t, p, null);
    expect(w.brakuje).toMatchObject({ zdjecia: 1, wpisy: 1 });
    expect(w.usuniete).toEqual(['zdj-brak', 'wpis-2']);
  });

  it('punkty wymagane muszą być done (na i brak wpisu to brak); punkt własny usunięty = usunięty i brak', () => {
    const p = baza({
      checks: {
        state: { 'a-1': { status: 'done', on: '2028-01-01' }, 'a-2': { status: 'na' } },
        custom: [{ id: 'moj-abcdef', stageId: 'e1', title: 't' }],
      },
    } as never);
    const t = transza('a', {
      required: { checks: ['a-1', 'a-2', 'a-3', 'moj-abcdef', 'moj-zniknal'] },
      evidence: { checks: ['a-1', 'moj-zniknal2'] },
    });
    const w = kompletnoscTranszy(t, p, null);
    expect(w.brakuje.punkty).toEqual(['a-2', 'a-3', 'moj-abcdef', 'moj-zniknal']);
    expect(w.usuniete).toEqual(['moj-zniknal2', 'moj-zniknal']);
  });

  it('punkt z danych: z listami sprawdzamy istnienie, bez list nie', () => {
    const listy = [{ punkty: [{ id: 'a-1' }] }] as never;
    const t = transza('a', { evidence: { checks: ['a-1', 'a-2'] } });
    expect(kompletnoscTranszy(t, baza(), null).usuniete).toEqual([]);
    expect(kompletnoscTranszy(t, baza(), listy).usuniete).toEqual(['a-2']);
  });
});

describe('propozycjaTransz', () => {
  const proces = { etapy: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } as never;
  it('etapy w kolejności procesu, nieznane odrzucone, stan bez etapów pominięty', () => {
    const stany = {
      stany: [
        { id: 's1', nazwa: 'S1', etapy: ['c', 'a', 'zz'] },
        { id: 's2', nazwa: 'S2', etapy: ['zz'] },
      ],
    };
    expect(propozycjaTransz(stany, proces)).toEqual([{ id: 's1', nazwa: 'S1', etapy: ['a', 'c'] }]);
  });
});

describe('rataInformacyjna', () => {
  const kredyt = { installment: 1000 };
  const wyp = (paidOn?: string) => [paidOn === undefined ? {} : { paidOn }];
  it('null bez kredytu albo bez wypłaty', () => {
    expect(rataInformacyjna(null, wyp('2028-01-01'), '2029-01-01')).toBeNull();
    expect(rataInformacyjna(undefined, wyp('2028-01-01'), '2029-01-01')).toBeNull();
    expect(rataInformacyjna(kredyt, wyp(), '2029-01-01')).toBeNull();
    expect(rataInformacyjna(kredyt, undefined, '2029-01-01')).toBeNull();
  });
  it('pierwsza wypłata = najwcześniejsza; pełne miesiące od niej', () => {
    const t = [{ paidOn: '2028-06-15' }, { paidOn: '2028-03-10' }, {}];
    expect(rataInformacyjna(kredyt, t, '2028-03-09')?.liczbaRat).toBe(0);
    expect(rataInformacyjna(kredyt, t, '2028-03-10')).toEqual({
      odDnia: '2028-03-10',
      liczbaRat: 0,
      sumaGr: 0,
      ograniczona: false,
    });
    expect(rataInformacyjna(kredyt, t, '2028-04-09')?.liczbaRat).toBe(0);
    expect(rataInformacyjna(kredyt, t, '2028-04-10')?.liczbaRat).toBe(1);
    expect(rataInformacyjna(kredyt, t, '2029-03-10')).toMatchObject({
      liczbaRat: 12,
      sumaGr: 12000,
    });
  });
  it('koniec miesiąca: przycięcie do ostatniego dnia', () => {
    const t = wyp('2028-01-31');
    expect(rataInformacyjna(kredyt, t, '2028-02-28')?.liczbaRat).toBe(0);
    expect(rataInformacyjna(kredyt, t, '2028-02-29')?.liczbaRat).toBe(1);
    expect(rataInformacyjna(kredyt, t, '2028-03-30')?.liczbaRat).toBe(1);
    expect(rataInformacyjna(kredyt, t, '2028-03-31')?.liczbaRat).toBe(2);
  });
  it('suma ograniczona do 2⁵³−1', () => {
    const r = rataInformacyjna({ installment: 100_000_000_000 }, wyp('0001-01-01'), '9999-12-31');
    expect(r).toMatchObject({ sumaGr: MAKS, ograniczona: true });
  });
  it('własność: przed pierwszą wypłatą rata 0; rata rośnie z dniem', () => {
    const dzien = fc
      .date({ min: new Date('2000-01-01'), max: new Date('2060-12-31'), noInvalidDate: true })
      .map((d) => d.toISOString().slice(0, 10));
    fc.assert(
      fc.property(dzien, dzien, dzien, (a, b, c) => {
        const [od, d1, d2] = [a, b, c].sort() as [string, string, string];
        const r0 = rataInformacyjna(kredyt, wyp(od), od);
        expect(r0?.sumaGr).toBe(0);
        const przed = rataInformacyjna(kredyt, wyp(c), '1999-12-31');
        expect(przed?.sumaGr).toBe(0);
        const r1 = rataInformacyjna(kredyt, wyp(od), d1)?.liczbaRat as number;
        const r2 = rataInformacyjna(kredyt, wyp(od), d2)?.liczbaRat as number;
        expect(r2).toBeGreaterThanOrEqual(r1);
      }),
    );
  });
});

describe('wplywZmian', () => {
  it('brak zmian — zera', () => {
    expect(wplywZmian(undefined)).toEqual({
      przyjeteGr: 0,
      proponowaneGr: 0,
      odrzuconeGr: 0,
      wgEtapu: [],
      ograniczona: false,
    });
  });
  it('sumy wg statusu; wgEtapu tylko przyjęte, bez etapu na końcu', () => {
    const w = wplywZmian([
      zmiana('1', 100, { stageId: 'b' }),
      zmiana('2', -30, { stageId: 'a' }),
      zmiana('3', 5),
      zmiana('4', 7, { stageId: 'a' }),
      zmiana('5', 11, { status: 'proposed', stageId: 'q' }),
      zmiana('6', -2, { status: 'rejected' }),
    ]);
    expect(w).toMatchObject({ przyjeteGr: 82, proponowaneGr: 11, odrzuconeGr: -2 });
    expect(w.wgEtapu).toEqual([
      { etap: 'a', przyjeteGr: -23 },
      { etap: 'b', przyjeteGr: 100 },
      { etap: null, przyjeteGr: 5 },
    ]);
  });
  it('kwoty poza zakresem ograniczone', () => {
    const w = wplywZmian([zmiana('1', MAKS), zmiana('2', MAKS, { stageId: 'a' })]);
    expect(w.przyjeteGr).toBe(MAKS);
    expect(w.wgEtapu.map((x) => x.przyjeteGr)).toEqual([MAKS, MAKS]);
    expect(w.ograniczona).toBe(true);
    expect(wplywZmian([zmiana('1', -MAKS), zmiana('2', -MAKS)]).przyjeteGr).toBe(-MAKS);
  });
  it('własność: suma wgEtapu = suma przyjętych (bez ograniczenia)', () => {
    const z = fc.record({
      delta: fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }).filter((d) => d !== 0),
      status: fc.constantFrom('proposed', 'accepted', 'rejected') as fc.Arbitrary<
        ZmianaZakresu['status']
      >,
      stageId: fc.option(fc.constantFrom('a', 'b', 'c'), { nil: undefined }),
    });
    fc.assert(
      fc.property(fc.array(z, { maxLength: 40 }), (lista) => {
        const zmiany = lista.map((x, i) =>
          zmiana(`z${i}`, x.delta, {
            status: x.status,
            ...(x.stageId ? { stageId: x.stageId } : {}),
          }),
        );
        const w = wplywZmian(zmiany);
        expect(w.wgEtapu.reduce((s, e) => s + e.przyjeteGr, 0)).toBe(w.przyjeteGr);
        expect(w.przyjeteGr).toBe(
          zmiany.filter((x) => x.status === 'accepted').reduce((s, x) => s + x.delta, 0),
        );
      }),
    );
  });
});

describe('csvFinansow', () => {
  it('bez danych: nagłówki, „brak” zamiast raty, BOM i CRLF', () => {
    const csv = csvFinansow({ wiersze: [], kompletnosc: new Map(), rata: null, zmiany: [] });
    expect(csv.startsWith('﻿Transza;')).toBe(true);
    expect(csv).toContain('\r\nbrak\r\n');
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
  });
  it('id zamiast nazw bez map; formuły w tytule zabezpieczone; puste kwoty puste', () => {
    const csv = csvFinansow({
      wiersze: [
        {
          id: 't',
          nazwa: '=1+1',
          etapy: ['e1'],
          planKosztuGr: null,
          etapyBezPlanu: ['e1'],
          kwotaGr: 100,
          dataPlanu: null,
          zrodloDaty: null,
          wydatkiDoDniaGr: -5,
          roznicaGr: -105,
          niepelny: false,
        },
      ],
      kompletnosc: new Map(),
      rata: null,
      zmiany: [zmiana('z', -250, { stageId: 'e1', contractorId: 'w', title: '@x' })],
    });
    expect(csv).toContain("\r\n'=1+1;e1;;1,00;;-0,05;-1,05;\r\n");
    expect(csv).toContain("\r\n2028-01-01;zmiana zakresu;'@x;e1;w;-2,50;przyjęta;\r\n");
  });
});
