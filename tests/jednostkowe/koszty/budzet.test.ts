import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harmonogram } from '@/budowa/harmonogram';
import { wczytajProces, type Proces } from '@/budowa/proces';
import { schematCennika } from '@/koszty/cennik';
import { budzet, odchylenieBp, type Budzet } from '@/koszty/budzet';
import { kosztorys, type GrupaWariantow, type Kosztorys } from '@/koszty/kosztorys';
import { przedmiar } from '@/koszty/przedmiar';
import type { Projekt } from '@/projekt/schemat';
import { KATALOG_WZORCOW, wczytajWzorzec, ZALOZENIA } from './pomocnicze';
import { najlepszyCzasMs } from '../pomocnicze/czas';

const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
async function proces(): Promise<Proces> {
  const w = await wczytajProces(async () =>
    JSON.parse(readFileSync(new URL('../../../dane/budowa/proces.json', import.meta.url), 'utf8')),
  );
  if (!w.ok) throw new Error(w.blad.join());
  return w.wartosc;
}
const cennik = () => schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
const koszt = (p: Projekt): Kosztorys =>
  kosztorys(przedmiar(p, null, ZALOZENIA), cennik(), p, null, '2035-01-01', {
    warianty: (czytaj('kosztorys-dom.warianty-fikcyjne.json') as { grupy: GrupaWariantow[] }).grupy,
  });
const bezKosztorysu = (): Kosztorys => kosztorys([], cennik(), {}, null, '2035-01-01');

type Oczekiwany = {
  etapy: {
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
  }[];
  razem: {
    planGr: number;
    wydatkiGr: number;
    odchylenieGr: number;
    odchylenieBp: number;
    niepelny: boolean;
  };
  oszczednosci: Budzet['oszczednosci'];
  ostrzezenia: Record<string, string[] | string>;
};

describe('wzorzec kosztorys-dom: 12 wydatków (budzet-licz.py)', async () => {
  const p = await proces();
  const projekt = wczytajWzorzec('kosztorys-dom');
  const oczek = czytaj('kosztorys-dom.budzet.json') as Oczekiwany;
  const h = harmonogram(p, projekt, '2027-09-01');
  const b = budzet(koszt(projekt), projekt, p, h);

  it('tabela etapów = ręczny plik, co do grosza', () => {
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
    ).toEqual(oczek.etapy);
  });
  it('razem i „gdzie zaoszczędziłem”', () => {
    expect(b.razem).toEqual(oczek.razem);
    expect(b.oszczednosci).toEqual(oczek.oszczednosci);
  });
  it('ostrzeżenia: każdy rodzaj dotyczy oczekiwanych wydatków', () => {
    const wg = (r: string) => b.ostrzezenia.filter((o) => o.rodzaj === r).map((o) => o.wydatekId);
    for (const [rodzaj, ids] of Object.entries(oczek.ostrzezenia)) {
      if (rodzaj === 'bez-pozycji') {
        expect(b.ostrzezenia.find((o) => o.rodzaj === rodzaj)?.komunikat).toMatch(/^6 wydatków/);
      } else expect(wg(rodzaj)).toEqual(ids);
    }
    expect(b.ostrzezenia).toHaveLength(Object.keys(oczek.ostrzezenia).length + 0 + 0);
  });
  it('suma etapów = razem (plan i wydatki)', () => {
    expect(b.etapy.reduce((s, e) => s + e.wydatkiGr, 0)).toBe(b.razem.wydatkiGr);
    expect(b.etapy.reduce((s, e) => s + (e.plan?.kwotaGr ?? 0), 0)).toBe(b.razem.planGr);
  });
  it('2000 wydatków < 10 ms', () => {
    const duzy = structuredClone(projekt);
    const costs = duzy.costs;
    if (!costs) throw new Error();
    costs.expenses = Array.from({ length: 2000 }, (_, i) => ({
      id: `x-${i}`,
      date: '2035-01-01',
      stageId: i % 2 === 0 ? 'dach' : 'stan-zero',
      kind: 'expense' as const,
      amount: 1000 + i,
      includesVat: i % 3 === 0,
      vatKey: 'vat-podstawowa',
      description: 'x',
      photos: [],
    }));
    const k = koszt(duzy);
    let w = budzet(k, duzy, p, h);
    const czas = najlepszyCzasMs(() => {
      w = budzet(k, duzy, p, h);
    });
    expect(czas).toBeLessThan(10);
    expect(w.etapy.reduce((s, e) => s + e.wydatkow, 0)).toBe(2000);
  });
});

describe('zasady budżetu', async () => {
  const p = await proces();
  const costs = (c: Partial<NonNullable<Projekt['costs']>>): Pick<Projekt, 'costs'> => ({
    costs: {
      priceSetId: 'ceny-fikcyjne',
      region: 'PL',
      prices: {},
      vatRates: {},
      variants: {},
      budget: {},
      items: [],
      expenses: [],
      ...c,
    },
  });
  const wyd = (id: string, o: Record<string, unknown> = {}) => ({
    id,
    date: '2035-01-01',
    stageId: 'dach',
    kind: 'expense' as const,
    amount: 1000,
    includesVat: true,
    description: 'x',
    photos: [],
    ...o,
  });

  it('odchylenie 0 przy wydatkach równych planowi', () => {
    const proj = costs({ budget: { dach: 1000 }, expenses: [wyd('a')] });
    const e = budzet(bezKosztorysu(), proj, p).etapy[0];
    expect(e).toMatchObject({ etap: 'dach', odchylenieGr: 0, odchylenieBp: 0 });
  });
  it('etap bez planu i bez wydatków jest pominięty; z wydatkami bez planu — odchylenie null', () => {
    expect(budzet(bezKosztorysu(), costs({}), p).etapy).toEqual([]);
    const e = budzet(bezKosztorysu(), costs({ expenses: [wyd('a')] }), p).etapy;
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ plan: null, odchylenieGr: null, odchylenieBp: null });
  });
  it('bez costs: pusty budżet', () => {
    const b = budzet(bezKosztorysu(), {}, p);
    expect(b.etapy).toEqual([]);
    expect(b.razem).toEqual({
      planGr: 0,
      wydatkiGr: 0,
      odchylenieGr: 0,
      odchylenieBp: null,
      niepelny: false,
    });
  });
  it('odchylenie w pb: połowa w górę, znak zachowany', () => {
    expect(odchylenieBp(1, 3)).toBe(3333);
    expect(odchylenieBp(-1, 3)).toBe(-3333);
    expect(odchylenieBp(1, 20_000)).toBe(1); // 0,5 pb → 1
    expect(odchylenieBp(1, 20_001)).toBe(0);
    expect(odchylenieBp(5, 0)).toBeNull();
    expect(odchylenieBp(0, 100)).toBe(0);
  });
  it('zwroty odejmują, netto ze stawką użytkownika i brutto', () => {
    const proj = costs({
      vatRates: { 'vat-podstawowa': 2300 },
      expenses: [
        wyd('a', { amount: 10_000, includesVat: false, vatKey: 'vat-podstawowa' }),
        wyd('b', { amount: 500, kind: 'refund' }),
      ],
    });
    const e = budzet(bezKosztorysu(), proj, p).etapy[0];
    expect(e).toMatchObject({ wydatkiGr: 12_300 - 500, wydatkow: 2, zwrotow: 1, niepelny: false });
  });
  it('wydatek netto bez stawki: ostrzeżenie i etap niepełny', () => {
    const b = budzet(bezKosztorysu(), costs({ expenses: [wyd('a', { includesVat: false })] }), p);
    expect(b.etapy[0]?.niepelny).toBe(true);
    expect(b.razem.niepelny).toBe(true);
    expect(b.ostrzezenia.some((o) => o.rodzaj === 'netto-bez-stawki')).toBe(true);
  });
  it('wydatek z nieznanym etapem tworzy wiersz z ostrzeżeniem', () => {
    const b = budzet(
      bezKosztorysu(),
      costs({ expenses: [wyd('a', { stageId: 'cos-innego' })] }),
      p,
    );
    expect(b.etapy[0]).toMatchObject({ etap: 'cos-innego', znany: false });
    expect(b.ostrzezenia[0]?.rodzaj).toBe('nieznany-etap');
  });
  it('plan ręczny dla nieznanego etapu bez wydatków trafia do tabeli', () => {
    const b = budzet(bezKosztorysu(), costs({ budget: { 'obcy-etap': 5 } }), p);
    expect(b.etapy.map((e) => e.etap)).toEqual(['obcy-etap']);
  });
  it('znany krok i pozycja własna — bez ostrzeżeń poza „bez pozycji”', () => {
    const proj = costs({
      items: [
        {
          id: 'moja',
          name: 'M',
          stageId: 'dach',
          unit: 'szt',
          quantity: 1,
          unitPrice: 1,
          includesVat: true,
        },
      ],
      expenses: [wyd('a', { stepId: 'wiezba-dachowa', itemId: 'moja' })],
    });
    expect(budzet(bezKosztorysu(), proj, p).ostrzezenia).toEqual([]);
  });
  it('zakończony: bez harmonogramu „nie wiadomo” (null)', () => {
    expect(
      budzet(bezKosztorysu(), costs({ expenses: [wyd('a')] }), p).etapy[0]?.zakonczony,
    ).toBeNull();
  });
  it('etap z samymi pominiętymi krokami jest zakończony; bez kroków — nie wiadomo', () => {
    const proj = costs({ budget: { dach: 100 }, expenses: [wyd('a', { amount: 40 })] });
    const stan = (e: { zrobione: number; obowiazujace: number; pominiete: number }) => ({
      procedura: null,
      kroki: [],
      etapy: [{ id: 'dach', plan: null, ...e }],
      ostrzezenia: [],
      dzien: '2035-01-01',
    });
    const b1 = budzet(
      bezKosztorysu(),
      proj,
      p,
      stan({ zrobione: 0, obowiazujace: 0, pominiete: 2 }),
    );
    expect(b1.etapy[0]?.zakonczony).toBe(true);
    expect(b1.oszczednosci).toEqual([
      { etap: 'dach', planGr: 100, wydatkiGr: 40, oszczednoscGr: 60 },
    ]);
    const b2 = budzet(
      bezKosztorysu(),
      proj,
      p,
      stan({ zrobione: 0, obowiazujace: 0, pominiete: 0 }),
    );
    expect(b2.etapy[0]?.zakonczony).toBeNull();
    const b3 = budzet(
      bezKosztorysu(),
      proj,
      p,
      stan({ zrobione: 1, obowiazujace: 2, pominiete: 0 }),
    );
    expect(b3.oszczednosci).toEqual([]);
  });
  it('oszczędności: tylko zakończone z wydatkami poniżej planu, malejąco', () => {
    const proj = costs({
      budget: { dach: 1000, 'stan-zero': 1000, instalacje: 1000, elewacja: 100 },
      expenses: [
        wyd('a', { amount: 900 }),
        wyd('b', { stageId: 'stan-zero', amount: 300 }),
        wyd('c', { stageId: 'instalacje', amount: 2000 }),
        wyd('d', { stageId: 'elewacja', amount: 100 }),
      ],
    });
    const stan = (id: string, zrobione: number, obowiazujace: number) => ({
      id,
      plan: null,
      zrobione,
      obowiazujace,
      pominiete: 0,
    });
    const h = {
      procedura: null,
      kroki: [],
      etapy: [
        stan('dach', 1, 1),
        stan('stan-zero', 2, 2),
        stan('instalacje', 3, 3),
        stan('elewacja', 1, 1),
      ],
      ostrzezenia: [],
      dzien: '2035-01-01',
    };
    expect(
      budzet(bezKosztorysu(), proj, p, h).oszczednosci.map((o) => [o.etap, o.oszczednoscGr]),
    ).toEqual([
      ['stan-zero', 700],
      ['dach', 100],
    ]);
  });
  it('wydatek sprzed planowanego startu etapu', () => {
    const h = {
      procedura: null,
      kroki: [],
      etapy: [
        {
          id: 'dach',
          plan: { start: '2035-02-01', koniec: '2035-03-01' },
          zrobione: 0,
          obowiazujace: 1,
          pominiete: 0,
        },
      ],
      ostrzezenia: [],
      dzien: '2035-01-01',
    };
    const b = budzet(bezKosztorysu(), costs({ expenses: [wyd('a')] }), p, h);
    expect(b.ostrzezenia.map((o) => o.rodzaj)).toEqual(['przed-planem', 'bez-pozycji']);
  });
});

describe('właściwości budżetu', async () => {
  const p = await proces();
  const etapyId = ['dach', 'stan-zero', 'wykonczenie', 'obcy-1', 'obcy-2'];
  const wydArb = fc.record({
    stage: fc.constantFrom(...etapyId),
    refund: fc.boolean(),
    amount: fc.integer({ min: 1, max: 10 ** 9 }),
    vat: fc.boolean(),
    st: fc.option(fc.integer({ min: 0, max: 10_000 }), { nil: undefined }),
  });
  it('suma etapów = razem; odchylenie = wydatki − plan; wszystko całkowite', () => {
    fc.assert(
      fc.property(
        fc.array(wydArb, { maxLength: 40 }),
        fc.dictionary(fc.constantFrom(...etapyId), fc.integer({ min: 0, max: 10 ** 9 })),
        (lista, budget) => {
          const proj: Pick<Projekt, 'costs'> = {
            costs: {
              priceSetId: 'x',
              region: 'PL',
              prices: {},
              vatRates: { 'vat-podstawowa': 2300 },
              variants: {},
              budget,
              items: [],
              expenses: lista.map((w, i) => ({
                id: `w-${i}`,
                date: '2035-01-01',
                stageId: w.stage,
                kind: w.refund ? ('refund' as const) : ('expense' as const),
                amount: w.amount,
                includesVat: w.vat,
                ...(w.st === undefined ? {} : { vatKey: 'vat-podstawowa' }),
                description: 'x',
                photos: [],
              })),
            },
          };
          const b = budzet(bezKosztorysu(), proj, p);
          expect(b.etapy.reduce((s, e) => s + e.wydatkiGr, 0)).toBe(b.razem.wydatkiGr);
          expect(b.etapy.reduce((s, e) => s + (e.plan?.kwotaGr ?? 0), 0)).toBe(b.razem.planGr);
          expect(b.razem.odchylenieGr).toBe(b.razem.wydatkiGr - b.razem.planGr);
          expect(b.etapy.reduce((s, e) => s + e.wydatkow, 0)).toBe(lista.length);
          for (const e of b.etapy) {
            expect(Number.isSafeInteger(e.wydatkiGr)).toBe(true);
            if (e.plan) {
              expect(e.odchylenieGr).toBe(e.wydatkiGr - e.plan.kwotaGr);
              if (e.plan.kwotaGr > 0) expect(Number.isSafeInteger(e.odchylenieBp)).toBe(true);
              else expect(e.odchylenieBp).toBeNull();
            }
          }
          expect(new Set(b.etapy.map((e) => e.etap)).size).toBe(b.etapy.length);
        },
      ),
    );
  });
});
