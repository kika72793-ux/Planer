import { describe, expect, it } from 'vitest';
import {
  formatujStawke,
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
