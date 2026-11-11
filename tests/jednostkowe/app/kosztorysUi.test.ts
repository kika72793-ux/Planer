import { describe, expect, it } from 'vitest';
import { ostrzezenieEksportuWydatkow } from '@/app/eksportRodo';
import {
  formatujStawke,
  nazwaPlikuCsv,
  noweIdPozycji,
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
