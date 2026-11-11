import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DZIELNIK_JEDNOSTKI, JEDNOSTKI_CENNIKA } from '@/koszty/jednostki';
import {
  MAKS_KWOTA_WPISANA_GR,
  formatujKwote,
  mnozKwote,
  parsujKwote,
  rozbijBrutto,
  vatOdNetto,
} from '@/koszty/kwoty';

describe('mnozKwote — zaokrąglenie połowy w górę raz na pozycję', () => {
  it('0,5 gr w górę, 0,49 w dół', () => {
    expect(mnozKwote(500, 'm', 1)).toBe(1n); // 0,5 m × 1 gr/m
    expect(mnozKwote(499, 'm', 1)).toBe(0n);
    expect(mnozKwote(1500, 'm', 1)).toBe(2n); // 1,5
    expect(mnozKwote(1499, 'm', 1)).toBe(1n);
  });
  it('1 mm² × 1 gr/m² = 0 gr', () => {
    expect(mnozKwote(1, 'm2', 1)).toBe(0n);
  });
  it('10¹⁵ mm³ × 10¹¹ gr/m³ bez utraty dokładności (10¹⁷ gr > 2⁵³)', () => {
    expect(mnozKwote(10 ** 15, 'm3', 10 ** 11)).toBe(10n ** 17n);
    expect(mnozKwote(10 ** 15 - 1, 'm3', 10 ** 11)).toBe(10n ** 17n - 100n);
  });
  it('sztuki i komplety bez dzielnika; zapas w punktach bazowych', () => {
    expect(mnozKwote(3, 'szt', 1999)).toBe(5997n);
    expect(mnozKwote(1, 'kpl', 100_000, 1000)).toBe(110_000n);
    expect(mnozKwote(1, 'szt', 5, 1000)).toBe(6n); // 5,5 → 6
    expect(mnozKwote(0, 'm', 100)).toBe(0n);
  });
  it.each([-1, 0.5, Number.NaN, 2 ** 53])('niepoprawna liczba %s to błąd programisty', (x) => {
    expect(() => mnozKwote(x, 'm', 1)).toThrow(RangeError);
    expect(() => mnozKwote(1, 'm', x)).toThrow(RangeError);
    expect(() => mnozKwote(1, 'm', 1, x)).toThrow(RangeError);
  });
  it('właściwość: wynik różni się od dokładnego iloczynu o najwyżej pół grosza', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 15 }),
        fc.constantFrom(...JEDNOSTKI_CENNIKA),
        fc.integer({ min: 0, max: 10 ** 11 }),
        fc.integer({ min: 0, max: 10_000 }),
        (q, j, cena, zapas) => {
          const D = BigInt(DZIELNIK_JEDNOSTKI[j]) * 10_000n;
          const dokladny = BigInt(q) * BigInt(10_000 + zapas) * BigInt(cena); // wartość × D
          const w = mnozKwote(q, j, cena, zapas);
          const roznica = 2n * (w * D - dokladny);
          expect(roznica > -D).toBe(true);
          expect(roznica <= D).toBe(true);
        },
      ),
    );
  });
});

describe('VAT w punktach bazowych', () => {
  it('VAT od netto: połowa w górę', () => {
    expect(vatOdNetto(100n, 1250)).toBe(13n); // 12,5 → 13
    expect(vatOdNetto(99n, 1250)).toBe(12n); // 12,375
    expect(vatOdNetto(0n, 1250)).toBe(0n);
  });
  it('rozbicie brutto: netto + VAT = brutto co do grosza', () => {
    expect(rozbijBrutto(11_250n, 1250)).toEqual({ nettoGr: 10_000n, vatGr: 1250n });
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        fc.integer({ min: 0, max: 10_000 }),
        (b, st) => {
          const { nettoGr, vatGr } = rozbijBrutto(b, st);
          expect(nettoGr + vatGr).toBe(b);
          expect(nettoGr <= b).toBe(true);
          // netto jest najbliższą całkowitą wartością b / (1 + st/10⁴)
          const d = BigInt(10_000 + st);
          expect(2n * (nettoGr * d - b * 10_000n) > -d).toBe(true);
          expect(2n * (nettoGr * d - b * 10_000n) <= d).toBe(true);
        },
      ),
    );
  });
  it('stawka 0 i 10 000 pb', () => {
    expect(vatOdNetto(12_345n, 0)).toBe(0n);
    expect(vatOdNetto(12_345n, 10_000)).toBe(12_345n);
    expect(rozbijBrutto(200n, 10_000)).toEqual({ nettoGr: 100n, vatGr: 100n });
  });
});

describe('formatujKwote', () => {
  const nb = ' ';
  it('grosze → „1 234,56 zł”', () => {
    expect(formatujKwote(123_456)).toBe(`1${nb}234,56${nb}zł`);
    expect(formatujKwote(0)).toBe(`0,00${nb}zł`);
    expect(formatujKwote(5)).toBe(`0,05${nb}zł`);
    expect(formatujKwote(100_000_000_000)).toBe(`1${nb}000${nb}000${nb}000,00${nb}zł`);
    expect(formatujKwote(-250n)).toBe(`-2,50${nb}zł`);
    expect(formatujKwote(10n ** 17n)).toBe(`1${nb}000${nb}000${nb}000${nb}000${nb}000,00${nb}zł`);
  });
  it('właściwość: format → parsowanie daje tę samą kwotę', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: MAKS_KWOTA_WPISANA_GR }), (gr) => {
        expect(parsujKwote(formatujKwote(gr))).toEqual({ ok: true, wartosc: gr });
      }),
    );
  });
});

describe('parsujKwote — na cyfrach', () => {
  const ok = (t: string) => {
    const w = parsujKwote(t);
    return w.ok ? w.wartosc : `błąd: ${w.blad}`;
  };
  it('poprawne zapisy', () => {
    expect(ok('1 234,56')).toBe(123_456);
    expect(ok('1 234,56')).toBe(123_456);
    expect(ok('123,45')).toBe(12_345);
    expect(ok('123.4')).toBe(12_340);
    expect(ok('7')).toBe(700);
    expect(ok('1234')).toBe(123_400);
    expect(ok('0,05')).toBe(5);
    expect(ok(' 12,50 zł ')).toBe(1250);
    expect(ok('3 PLN')).toBe(300);
    expect(ok('1 000 000')).toBe(100_000_000);
    expect(ok('1000000000')).toBe(100_000_000_000);
  });
  it('odrzuca: „1,234”, „-5”, puste, śmieci, za dużo', () => {
    expect(ok('1,234')).toMatch(/^błąd/);
    expect(ok('-5')).toMatch(/^błąd/);
    expect(ok('−5')).toMatch(/^błąd/);
    expect(ok('')).toMatch(/^błąd/);
    expect(ok('   ')).toMatch(/^błąd/);
    expect(ok('abc')).toMatch(/^błąd/);
    expect(ok('1,2,3')).toMatch(/^błąd/);
    expect(ok('1 23')).toMatch(/^błąd/);
    expect(ok('12,')).toMatch(/^błąd/);
    expect(ok(',5')).toMatch(/^błąd/);
    expect(ok('1000000000,01')).toMatch(/^błąd/);
  });
  it('„12.” i „12,” (znak dziesiętny bez cyfr) to „Niepoprawna kwota.” (E17-06, D7)', () => {
    expect(ok('12.')).toBe('błąd: Niepoprawna kwota.');
    expect(ok('12,')).toBe('błąd: Niepoprawna kwota.');
    expect(ok('12.345')).toBe('błąd: Najwyżej 2 miejsca po przecinku.');
  });
});
