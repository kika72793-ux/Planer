import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DZIELNIK_JEDNOSTKI,
  JEDNOSTKI_CENNIKA,
  MIARA_JEDNOSTKI,
  MIARY,
  MIARY_ELEMENTU,
  RODZAJE_ELEMENTOW,
  formatujMiare,
  jednostkaPasujeDoElementu,
  mm2NaM2,
  mm3NaM3,
  mmNaMetry,
  naJednostkeGlowna,
  sztukiNaTekst,
  wDol,
} from '@/koszty/jednostki';

describe('przeliczniki jednostek (dzielenie całkowite z resztą)', () => {
  it('mm → m, mm² → m², mm³ → m³ z obcięciem do 2 miejsc', () => {
    expect(mmNaMetry(0)).toBe('0,00 m');
    expect(mmNaMetry(4000)).toBe('4,00 m');
    expect(mmNaMetry(3999)).toBe('3,99 m');
    expect(mmNaMetry(1009)).toBe('1,00 m');
    expect(mmNaMetry(1010)).toBe('1,01 m');
    expect(mm2NaM2(65_520_000)).toBe('65,52 m²');
    expect(mm2NaM2(9_999)).toBe('0,00 m²');
    expect(mm2NaM2(10_000)).toBe('0,01 m²');
    expect(mm3NaM3(10_800_000_000)).toBe('10,80 m³');
    expect(mm3NaM3(9_999_999)).toBe('0,00 m³');
  });

  it('wartości największe: 1000 m³ = 10¹² mm³ i 10¹⁵ mm³ bez utraty dokładności', () => {
    expect(mm3NaM3(10 ** 12)).toBe('1000,00 m³');
    expect(mm3NaM3(10 ** 15 + 123_456_789)).toBe('1000000,12 m³');
    expect(mm3NaM3(Number.MAX_SAFE_INTEGER)).toBe('9007199,25 m³');
  });

  it('sztuki bez miejsc po przecinku', () => {
    expect(sztukiNaTekst(3)).toBe('3 szt.');
  });

  it.each([-1, 0.5, Number.NaN, 2 ** 53])('ilość %s jest błędem programisty', (x) => {
    expect(() => mmNaMetry(x)).toThrow(RangeError);
    expect(() => sztukiNaTekst(x)).toThrow(RangeError);
  });

  it('formatujMiare wybiera jednostkę wg miary', () => {
    expect(formatujMiare('dlugoscMm', 2500)).toBe('2,50 m');
    expect(formatujMiare('poleMm2', 2_500_000)).toBe('2,50 m²');
    expect(formatujMiare('objetoscMm3', 2_500_000_000)).toBe('2,50 m³');
    expect(formatujMiare('sztuki', 2)).toBe('2 szt.');
  });

  it('wDol zaokrągla w dół z tolerancją na szum', () => {
    expect(wDol(4999.9999999)).toBe(5000);
    expect(wDol(4999.99)).toBe(4999);
    expect(wDol(0)).toBe(0);
  });

  it('właściwość: całkowite + setne odtwarzają ilość z dokładnością poniżej 0,01 jednostki', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 15 }),
        fc.constantFrom(1000, 1_000_000, 1_000_000_000),
        (ilosc, dzielnik) => {
          const { calkowite, setne } = naJednostkeGlowna(ilosc, dzielnik);
          expect(setne).toBeGreaterThanOrEqual(0);
          expect(setne).toBeLessThan(100);
          const przyblizenie = calkowite * dzielnik + (setne * dzielnik) / 100;
          expect(przyblizenie).toBeLessThanOrEqual(ilosc);
          expect(ilosc - przyblizenie).toBeLessThan(dzielnik / 100);
        },
      ),
    );
  });
});

describe('miary elementów i jednostki cennika', () => {
  it('każdy element ma miary, a każda miara jest znana', () => {
    expect(Object.keys(MIARY_ELEMENTU).sort()).toEqual([...RODZAJE_ELEMENTOW].sort());
    for (const r of RODZAJE_ELEMENTOW) {
      expect(MIARY_ELEMENTU[r].length).toBeGreaterThan(0);
      for (const m of MIARY_ELEMENTU[r]) expect(MIARY).toContain(m);
    }
  });

  it('jednostki cennika: miara i dzielnik dla każdej', () => {
    for (const j of JEDNOSTKI_CENNIKA) {
      expect(MIARY).toContain(MIARA_JEDNOSTKI[j]);
      expect(DZIELNIK_JEDNOSTKI[j]).toBeGreaterThan(0);
    }
    expect(DZIELNIK_JEDNOSTKI.m3).toBe(10 ** 9);
  });

  it('jednostka musi odpowiadać miarze elementu', () => {
    expect(jednostkaPasujeDoElementu('m3', 'fundament')).toBe(true);
    expect(jednostkaPasujeDoElementu('m2', 'fundament')).toBe(false);
    expect(jednostkaPasujeDoElementu('kpl', 'mebel')).toBe(true);
    expect(jednostkaPasujeDoElementu('szt', 'posadzka')).toBe(false);
    expect(jednostkaPasujeDoElementu('m', 'ogrodzenie')).toBe(true);
  });
});
