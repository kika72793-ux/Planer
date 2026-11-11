import { describe, expect, it } from 'vitest';
import { ostrzezenieEksportuWydatkow } from '@/app/eksportRodo';
import { projektDemo } from '@/projekt/demo';
import { zastosuj } from '@/projekt/operacje';
import { MAKS_WYDATKOW, type Projekt, type Wydatek } from '@/projekt/schemat';
import {
  formatujStawke,
  nazwaPlikuCsv,
  nazwaStawkiVat,
  noweIdPozycji,
  opisBleduKosztorysu,
  parsujIlosc,
  parsujStawke,
  stawkaDoEdycji,
  zalozeniaZProjektu,
} from '@/app/kosztorysUi';

const ZAL = {
  lawaSzerokoscMm: 600,
  lawaWysokoscMm: 300,
  scianaFundamentowaGruboscMm: 300,
  scianaFundamentowaWysokoscMm: 600,
  gruboscScianBudynkowMm: 250,
};

describe('panel kosztorysu — logika (E17-02c)', () => {
  it('założenia: dane albo nadpisania fundamentu z projektu', () => {
    expect(zalozeniaZProjektu(ZAL, undefined)).toEqual(ZAL);
    const costs = {
      priceSetId: 'x',
      region: 'PL' as const,
      prices: {},
      vatRates: {},
      variants: {},
      budget: {},
      items: [],
      expenses: [],
      foundation: { footingWidth: 700, footingHeight: 400, wallHeight: 900 },
    };
    expect(zalozeniaZProjektu(ZAL, costs)).toEqual({
      ...ZAL,
      lawaSzerokoscMm: 700,
      lawaWysokoscMm: 400,
      scianaFundamentowaWysokoscMm: 900,
    });
  });

  it('stawka VAT: parsowanie, format i tekst do edycji', () => {
    expect(parsujStawke('8')).toEqual({ ok: true, wartosc: 800 });
    expect(parsujStawke('8,5 %')).toEqual({ ok: true, wartosc: 850 });
    expect(parsujStawke('23.05')).toEqual({ ok: true, wartosc: 2305 });
    expect(parsujStawke('101').ok).toBe(false);
    expect(parsujStawke('abc').ok).toBe(false);
    expect(formatujStawke(800)).toBe('8,00 %');
    expect(stawkaDoEdycji(800)).toBe('8');
    expect(stawkaDoEdycji(850)).toBe('8,5');
  });

  it('ilość pozycji własnej: jednostka główna → jednostki całkowite', () => {
    expect(parsujIlosc('2,5', 'm2')).toEqual({ ok: true, wartosc: 2_500_000 });
    expect(parsujIlosc('12', 'm')).toEqual({ ok: true, wartosc: 12_000 });
    expect(parsujIlosc('3', 'szt')).toEqual({ ok: true, wartosc: 3 });
    expect(parsujIlosc('1,5', 'szt').ok).toBe(false);
    expect(parsujIlosc('-1', 'm').ok).toBe(false);
  });

  it('id pozycji własnej jest losowe i nie używa zajętych', () => {
    expect(noweIdPozycji()).toMatch(/^pozycja-[a-z0-9]{8}$/);
    expect(noweIdPozycji()).not.toBe(noweIdPozycji());
  });
});

describe('eksport kosztorysu — nazwy plików i ostrzeżenie RODO (E17-05c)', () => {
  it('nazwa pliku CSV: kosztorys-<projekt>-<data>, wydatki i budżet z przyrostkiem', () => {
    expect(nazwaPlikuCsv('kosztorys', '141201_1.0001.47/69', '2027-09-01')).toBe(
      'kosztorys-141201_1.0001.47_69-2027-09-01.csv',
    );
    expect(nazwaPlikuCsv('wydatki', null, '2027-09-01')).toBe(
      'kosztorys-projekt-2027-09-01-wydatki.csv',
    );
    expect(nazwaPlikuCsv('budzet', undefined, '2027-09-01')).toBe(
      'kosztorys-projekt-2027-09-01-budzet.csv',
    );
  });

  it('ostrzeżenie tylko, gdy są wydatki', () => {
    const costs = {
      priceSetId: 'x',
      region: 'PL' as const,
      prices: {},
      vatRates: {},
      variants: {},
      budget: {},
      items: [],
      expenses: [],
    };
    expect(ostrzezenieEksportuWydatkow({})).toBeNull();
    expect(ostrzezenieEksportuWydatkow({ costs })).toBeNull();
    const tekst = ostrzezenieEksportuWydatkow({
      costs: {
        ...costs,
        expenses: [
          {
            id: 'wydatek-1',
            date: '2027-01-01',
            stageId: 'stan-zero',
            kind: 'expense',
            amount: 100,
            includesVat: true,
            description: 'Beton',
            photos: [],
          },
        ],
      },
    });
    expect(tekst).toContain('RODO');
    expect(tekst).toContain('1 wydatków');
  });
});

describe('panel kosztorysu — poprawki po recenzji etapu 17', () => {
  const CZAS = new Date('2026-11-11T12:00:00.000Z');
  const wydatek = (id: string): Wydatek => ({
    id,
    date: '2027-05-12',
    stageId: 'stan-zero',
    kind: 'expense',
    amount: 100,
    includesVat: true,
    description: 'Beton',
    photos: [],
  });
  const zKosztorysem = (): Projekt => {
    const w = zastosuj(
      projektDemo(),
      { type: 'setCostPlan', plan: { priceSetId: 'ceny-pl', region: 'PL' } },
      CZAS,
    );
    if (!w.ok) throw new Error('setCostPlan');
    return w.wartosc.projekt;
  };

  it('W5: ponad limit wydatków — czytelna przyczyna „Najwyżej 2000 wydatków”', () => {
    const p = zKosztorysem();
    if (!p.costs) throw new Error('brak kosztorysu');
    const pelny: Projekt = {
      ...p,
      costs: {
        ...p.costs,
        expenses: Array.from({ length: MAKS_WYDATKOW }, (_, i) => wydatek(`wyd-${i}`)),
      },
    };
    const w = zastosuj(pelny, { type: 'setExpense', expense: wydatek('wyd-nowy') }, CZAS);
    if (w.ok) throw new Error('operacja przyjęta');
    expect(w.blad.kod).toBe('niepoprawny-wynik');
    const opis = opisBleduKosztorysu(w.blad);
    expect(opis).toMatch(/^Najwyżej 2000 wydatków/);
    expect(opis).not.toMatch(/array|<=|costs\./);
  });

  it('W5: inne błędy — jak opisBledu (bez ścieżki pola), także niepoprawny-wynik bez limitu', () => {
    expect(
      opisBleduKosztorysu({ kod: 'brak-w-kosztorysie', komunikaty: ['Nie ma wydatku „x”'] }),
    ).toBe('Nie ma wydatku „x”');
    expect(
      opisBleduKosztorysu({
        kod: 'niepoprawny-wynik',
        komunikaty: ['costs.expenses[3].id: Powtórzony identyfikator'],
      }),
    ).toBe('Powtórzony identyfikator');
    expect(
      opisBleduKosztorysu({
        kod: 'niepoprawny-wynik',
        komunikaty: ['constructor: Za duża wartość: <=5'],
      }),
    ).toBe('Za duża wartość: <=5');
    expect(
      opisBleduKosztorysu({
        kod: 'niepoprawny-wynik',
        komunikaty: ['costs.prices: Najwyżej 1000 wpisów'],
      }),
    ).toBe('Najwyżej 1000 własnych cen.');
  });

  it('D4: nazwy stawek VAT po polsku, bez liczb; nieznany klucz bez zmian (także „constructor”)', () => {
    expect(nazwaStawkiVat('vat-podstawowa')).toBe('podstawowa');
    expect(nazwaStawkiVat('vat-obnizona-budownictwo')).toBe('obniżona — budownictwo mieszkaniowe');
    expect(nazwaStawkiVat('constructor')).toBe('constructor');
    expect(
      nazwaStawkiVat('vat-podstawowa') + nazwaStawkiVat('vat-obnizona-budownictwo'),
    ).not.toMatch(/\d/);
  });

  it('D1: komunikat stawki bez przykładowych stawek z pamięci', () => {
    const w = parsujStawke('abc');
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad).toBe('Wpisz stawkę w procentach, np. 12,5.');
  });
});
