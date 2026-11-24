import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAKS_WPISANA_DLUGOSC, parsujDlugosc, parsujKat } from '@/wspolne/jednostki';
import { obliczDlugosc, obliczKat } from '@/wspolne/wyrazenia';

const mm = (t: string, j?: 'm' | 'cm' | 'mm') => {
  const w = obliczDlugosc(t, j);
  if (!w.ok) throw new Error(w.blad);
  return w.wartosc;
};
const blad = (t: string) => {
  const w = obliczDlugosc(t);
  if (w.ok) throw new Error(`oczekiwano błędu dla „${t}”, jest ${w.wartosc}`);
  return w.blad;
};

describe('obliczDlugosc — tablica', () => {
  it.each([
    ['22+3', 25_000],
    ['9,00+0,25', 9_250],
    ['9.00+0.25', 9_250],
    ['2 m + 30 cm', 2_300],
    ['(4+2)/3', 2_000],
    ['4,5*2', 9_000],
    ['4,5×2', 9_000],
    ['(4+2):3', 2_000],
    ['10-2,5', 7_500],
    ['10−2,5', 7_500],
    ['-3+5', 2_000],
    ['+3+5', 8_000],
    ['2 m * 3', 6_000],
    ['6 m / 2', 3_000],
    ['6 m / 2 m', 3_000],
    ['5000 mm + 1', 6_000],
    ['2 cm + 3 mm', 23],
    ['2*(3+4)', 14_000],
    ['--3+1', 4_000],
    ['0,1+0,2', 300],
    ['1/3', 333],
    ['2/3', 667],
    ['-2/3', -667],
    ['0,0005 m + 0', 1],
    ['-0,0005 m + 0', -1],
    ['0,0004 m + 0', 0],
    ['1-1', 0],
  ])('„%s” → %i mm', (t, oczekiwane) => {
    expect(mm(t)).toBe(oczekiwane);
  });

  it('jednostka domyślna dotyczy składników bez jednostki', () => {
    expect(mm('100+20', 'cm')).toBe(1_200);
    expect(mm('100+20', 'mm')).toBe(120);
    expect(mm('100+20 cm', 'mm')).toBe(300);
  });

  it('zwykła liczba idzie jak parsujDlugosc (te same wyniki i komunikaty)', () => {
    for (const t of ['4,00', '400 cm', '4 m', '4 000', '4,5 mm', '', 'abc', '-3', '1.200 cm']) {
      expect(obliczDlugosc(t)).toEqual(parsujDlugosc(t));
    }
  });

  it.each([
    ['1/0', /zero/],
    ['2+', /wyrażeniem/],
    ['(2+3', /wyrażeniem/],
    ['2+3)', /wyrażeniem/],
    ['alert(1)', /wyrażeniem/],
    ['2 +* 3', /wyrażeniem/],
    ['2 mx + 1', /wyrażeniem/],
    ['4 000+1', /wyrażeniem/],
    ['2 m * 3 m', /nie daje długości/],
    ['2 / 3 m', /nie daje długości/],
    ['1/(1-1)', /zero/],
    ['9999*9999', /przekracza/],
    ['2*(((1))', /wyrażeniem/],
  ])('błąd po polsku: „%s”', (t, wzorzec) => {
    expect(blad(t)).toMatch(wzorzec);
  });

  it('65 znaków → błąd, 64 → liczy', () => {
    expect(blad('1+'.repeat(32) + '1')).toMatch(/za długie/);
    expect(blad('1'.repeat(65))).toMatch(/za długie/);
    expect(mm('1+'.repeat(31) + '11')).toBe(42_000);
  });

  it('wynik poza zakresem 10 km jest błędem, 10 km jeszcze nie', () => {
    expect(mm('5000+5000')).toBe(MAKS_WPISANA_DLUGOSC);
    expect(blad('5000+5001')).toMatch(/przekracza 10\s000 m/);
    expect(blad('-5000-5001')).toMatch(/przekracza/);
  });

  it('wyraz bez liter i bez eval: kod w tekście nie jest wykonywany', () => {
    for (const t of [
      'alert(1)',
      'process.exit()',
      '1;2',
      '`1`',
      '[1]',
      '2**3',
      '1e3+1',
      '0x10+1',
    ]) {
      expect(obliczDlugosc(t).ok).toBe(false);
    }
  });
});

describe('obliczDlugosc — własności', () => {
  const dl = fc.integer({ min: -1_000_000, max: 1_000_000 });
  const wM = (x: number) =>
    `${x < 0 ? '-' : ''}${Math.trunc(Math.abs(x) / 1000)},${String(Math.abs(x) % 1000).padStart(3, '0')}`;
  it('a+b, a−b, a×n dają dokładny wynik całkowity', () => {
    fc.assert(
      fc.property(dl, dl, fc.integer({ min: -9, max: 9 }), (a, b, n) => {
        expect(mm(`${wM(a)}+${wM(b)}`)).toBe(a + b === 0 ? 0 : a + b);
        expect(mm(`${wM(a)}-(${wM(b)})`)).toBe(a - b === 0 ? 0 : a - b);
        expect(mm(`(${wM(a)})*${n < 0 ? `(${n})` : n}`)).toBe(a * n === 0 ? 0 : a * n);
      }),
    );
  });
  it('wynik jest zawsze liczbą całkowitą (też przy dzieleniu) albo błędem', () => {
    fc.assert(
      fc.property(dl, fc.integer({ min: -50, max: 50 }), (a, n) => {
        const w = obliczDlugosc(`${wM(a)}/${n < 0 ? `(${n})` : n}`);
        if (n === 0) expect(w.ok).toBe(false);
        else {
          expect(w.ok).toBe(true);
          if (w.ok) expect(Number.isInteger(w.wartosc)).toBe(true);
          if (w.ok) expect(Math.abs(w.wartosc - a / n)).toBeLessThanOrEqual(0.5);
        }
      }),
    );
  });
  it('dowolny tekst: nigdy wyjątek, a sukces jest całkowity', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (t) => {
        const w = obliczDlugosc(t);
        if (w.ok) expect(Number.isSafeInteger(w.wartosc)).toBe(true);
      }),
    );
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9+\-*/:()×, m]{0,64}$/), (t) => {
        const w = obliczDlugosc(t);
        if (w.ok) expect(Number.isSafeInteger(w.wartosc)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });
});

describe('obliczKat', () => {
  it('liczy w setnych stopnia', () => {
    const k = (t: string) => {
      const w = obliczKat(t);
      if (!w.ok) throw new Error(w.blad);
      return w.wartosc;
    };
    expect(k('30+15')).toBe(4_500);
    expect(k('90/4')).toBe(2_250);
    expect(k('45° + 45')).toBe(9_000);
    expect(k('12,5*2')).toBe(2_500);
    expect(k('(1+2)/3 - 1')).toBe(0);
  });
  it('zwykły kąt idzie przez parsujKat', () => {
    for (const t of ['35', '35,5°', '', 'x', '-10']) expect(obliczKat(t)).toEqual(parsujKat(t));
  });
  it('błędy po polsku', () => {
    for (const t of ['1/0', '2+', '30 m + 1', '2*3°*4°']) {
      const w = obliczKat(t);
      expect(w.ok).toBe(false);
    }
    expect(obliczKat('9'.repeat(40) + '+1').ok).toBe(false);
    expect(obliczKat('1'.repeat(65)).ok).toBe(false);
  });
});

describe('bez eval i new Function (CSP)', () => {
  it('źródło parsera nie używa eval ani Function', () => {
    const zrodlo = readFileSync('src/wspolne/wyrazenia.ts', 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    expect(zrodlo).not.toMatch(/\beval\s*\(/);
    expect(zrodlo).not.toMatch(/\bFunction\s*\(/);
    expect(zrodlo).not.toMatch(/new\s+Function/);
  });
});
