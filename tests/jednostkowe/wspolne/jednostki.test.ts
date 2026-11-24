import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  czyMm,
  formatujKat,
  formatujPojemnosc,
  formatujM,
  formatujMDokladnie,
  formatujMWDol,
  formatujPole,
  MAKS_WPISANA_DLUGOSC,
  mmNaM,
  mNaMm,
  normalizujKat,
  parsujDlugosc,
  parsujKat,
  setneNaStopnie,
  stopnieNaSetne,
} from '@/wspolne/jednostki';
import { porazka, sukces } from '@/wspolne/wynik';

describe('mNaMm i mmNaM', () => {
  it('nie ma błędów zmiennoprzecinkowych (0,1 + 0,2 = 0,3)', () => {
    expect(mNaMm(0.1) + mNaMm(0.2)).toBe(mNaMm(0.3));
    expect(mNaMm(20.8)).toBe(20800);
    expect(mNaMm(48.1)).toBe(48100);
  });

  it('zaokrągla do 1 mm od zera i bez ujemnego zera', () => {
    expect(mNaMm(1.0004)).toBe(1000);
    expect(mNaMm(0.0005)).toBe(1);
    expect(mNaMm(-0.0005)).toBe(-1);
    expect(Object.is(mNaMm(-0.0001), 0)).toBe(true);
  });

  it('odrzuca wartości nieskończone', () => {
    expect(() => mNaMm(Number.NaN)).toThrow(RangeError);
    expect(() => mNaMm(Infinity)).toThrow(RangeError);
  });

  it('mm → m → mm daje tę samą liczbę', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e9, max: 1e9 }), (mm) => {
        expect(mNaMm(mmNaM(mm))).toBe(mm);
      }),
    );
  });

  it('czyMm przyjmuje tylko bezpieczne liczby całkowite', () => {
    expect(czyMm(4000)).toBe(true);
    expect(czyMm(-1)).toBe(true);
    expect(czyMm(4000.5)).toBe(false);
    expect(czyMm('4000')).toBe(false);
    expect(czyMm(2 ** 53)).toBe(false);
  });
});

describe('kąty', () => {
  it('stopnie ↔ setne stopnia', () => {
    expect(stopnieNaSetne(35)).toBe(3500);
    expect(stopnieNaSetne(12.345)).toBe(1235);
    expect(setneNaStopnie(3550)).toBe(35.5);
    expect(() => stopnieNaSetne(Number.NaN)).toThrow(RangeError);
  });

  it('normalizuje do [0°, 360°)', () => {
    expect(normalizujKat(0)).toBe(0);
    expect(normalizujKat(36_000)).toBe(0);
    expect(normalizujKat(-9000)).toBe(27_000);
    expect(normalizujKat(45_000)).toBe(9000);
    expect(Object.is(normalizujKat(-36_000), 0)).toBe(true);
  });

  it('formatuje bez zbędnych zer', () => {
    expect(formatujKat(3500)).toBe('35°');
    expect(formatujPojemnosc(10_000)).toBe('10 m³');
    expect(formatujPojemnosc(2500)).toBe('2,5 m³');
    expect(formatujPojemnosc(100_000)).toBe('100 m³');
    expect(formatujPojemnosc(0)).toBe('0 m³');
    expect(formatujPojemnosc(1234)).toBe('1,234 m³');
    expect(formatujKat(1250)).toBe('12,5°');
    expect(formatujKat(1225)).toBe('12,25°');
    expect(formatujKat(10_000)).toBe('100°');
    expect(formatujKat(0)).toBe('0°');
  });
});

describe('formatowanie', () => {
  it('formatuje metry po polsku', () => {
    expect(formatujM(4000)).toBe('4,00 m');
    expect(formatujM(20800)).toBe('20,80 m');
    expect(formatujM(5)).toBe('0,01 m');
    expect(formatujM(4)).toBe('0,00 m');
    expect(formatujM(-350)).toBe('-0,35 m');
    expect(formatujM(3520, 1)).toBe('3,5 m');
    expect(formatujM(3521, 3)).toBe('3,521 m');
    expect(formatujM(3521, 0)).toBe('4 m');
  });

  it('formatuje dokładnie: centymetry z 2 miejscami, milimetry z 3', () => {
    expect(formatujMDokladnie(4000)).toBe('4,00 m');
    expect(formatujMDokladnie(4005)).toBe('4,005 m');
    expect(formatujMDokladnie(-1)).toBe('-0,001 m');
    fc.assert(
      fc.property(fc.integer({ min: -10_000_000, max: 10_000_000 }), (mm) => {
        expect(parsujDlugosc(formatujMDokladnie(mm))).toEqual(sukces(mm));
      }),
    );
  });

  it('formatuje odległość w dół (ADR-009), z tolerancją na szum obliczeń', () => {
    expect(formatujMWDol(3999.6)).toBe('3,99 m');
    expect(formatujMWDol(4000)).toBe('4,00 m');
    expect(formatujMWDol(4999.999999999999)).toBe('5,00 m');
    expect(formatujMWDol(4009.99)).toBe('4,00 m');
    expect(formatujMWDol(0.4)).toBe('0,00 m');
    expect(formatujMWDol(-5)).toBe('-0,01 m');
  });

  it('formatuje pole działki demo (20,8 × 48,1 m)', () => {
    expect(formatujPole(20_800 * 48_100)).toBe('1000,48 m²');
    expect(formatujPole(0)).toBe('0,00 m²');
  });
});

describe('parsujDlugosc', () => {
  it.each([
    ['4,00', 4000],
    ['4.00', 4000],
    ['4', 4000],
    [' 4 m ', 4000],
    ['4,5m', 4500],
    ['400 cm', 4000],
    ['400,5cm', 4005],
    ['4000 mm', 4000],
    ['0,001', 1],
    ['4,100', 4100],
    ['-1,25', -1250],
    ['+2', 2000],
    ['-0', 0],
    ['4 000 mm', 4000],
    ['20,80', 20800],
  ])('„%s” → %i mm', (tekst, mm) => {
    expect(parsujDlugosc(tekst)).toEqual(sukces(mm));
  });

  it.each(['1.200 cm', '4,000 cm', '400,55 cm', '400,50 cm'])(
    'odrzuca więcej niż jedną cyfrę po przecinku w centymetrach: „%s”',
    (tekst) => {
      const w = parsujDlugosc(tekst);
      expect(!w.ok && w.blad).toMatch(/najwyżej jedną cyfrę/);
    },
  );

  it.each(['4.000 mm', '4,000 mm', '4000,0 mm', '1,5 mm'])(
    'odrzuca część ułamkową w milimetrach: „%s”',
    (tekst) => {
      const w = parsujDlugosc(tekst);
      expect(!w.ok && w.blad).toMatch(/liczbę całkowitą/);
    },
  );

  it('używa jednostki domyślnej, gdy jej nie wpisano', () => {
    expect(parsujDlugosc('400', 'cm')).toEqual(sukces(4000));
    expect(parsujDlugosc('400', 'mm')).toEqual(sukces(400));
    expect(parsujDlugosc('4,5', 'mm').ok).toBe(false);
  });

  it.each(['4,0005', '0,0001 m'])('odrzuca „%s” — dokładniej niż 1 mm', (tekst) => {
    const w = parsujDlugosc(tekst);
    expect(w.ok).toBe(false);
    expect(!w.ok && w.blad).toMatch(/1 mm/);
  });

  it.each([
    '',
    '  ',
    'abc',
    '4,00,0',
    '1e3',
    '4 km',
    ',5',
    '4,',
    '--4',
    '4 m m',
    '4 0',
    '40 00 mm',
    '3 5',
  ])('odrzuca niepoprawny tekst „%s”', (tekst) => {
    expect(parsujDlugosc(tekst).ok).toBe(false);
  });

  it('odrzuca długości ponad limit i liczby poza zakresem', () => {
    expect(parsujDlugosc(`${MAKS_WPISANA_DLUGOSC + 1} mm`).ok).toBe(false);
    expect(parsujDlugosc(`${MAKS_WPISANA_DLUGOSC} mm`)).toEqual(sukces(MAKS_WPISANA_DLUGOSC));
    expect(parsujDlugosc('99999999999999999999').ok).toBe(false);
  });

  it('formatuj → parsuj zachowuje centymetry', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1_000_000, max: 1_000_000 }), (cm) => {
        const mm = cm * 10;
        expect(parsujDlugosc(formatujM(mm))).toEqual(sukces(mm));
      }),
    );
  });
});

describe('parsujKat', () => {
  it.each([
    ['35', 3500],
    ['35,5', 3550],
    ['35.25°', 3525],
    [' 0 ', 0],
    ['-90', -9000],
  ])('„%s” → %i', (tekst, setne) => {
    expect(parsujKat(tekst)).toEqual(sukces(setne));
  });

  it('odrzuca puste, niepoprawne i zbyt dokładne', () => {
    expect(parsujKat('')).toEqual(porazka('Wpisz kąt'));
    expect(parsujKat('abc').ok).toBe(false);
    expect(parsujKat('35,125').ok).toBe(false);
  });
});

describe('grupowanie tysięcy (E23-03a)', () => {
  it('formatujPole od 10 000 m² z NBSP, 9 999,99 bez', () => {
    expect(formatujPole(12_500_000_000)).toBe('12\u00a0500,00 m²');
    expect(formatujPole(9_999_990_000)).toBe('9999,99 m²');
    expect(formatujPole(10_000_000_000)).toBe('10\u00a0000,00 m²');
    expect(formatujPole(-12_500_000_000)).toBe('-12\u00a0500,00 m²');
  });
  it('formatujM grupuje; formatujMDokladnie nie', () => {
    expect(formatujM(10_000_000)).toBe('10\u00a0000,00 m');
    expect(formatujM(9_999_000)).toBe('9999,00 m');
    expect(formatujMDokladnie(10_000_000)).toBe('10000,00 m');
    expect(parsujDlugosc(formatujM(10_000_000))).toEqual({ ok: true, wartosc: 10_000_000 });
  });
});
