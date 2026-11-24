import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  formatM,
  mmZTekstu,
  na2180,
  naLokalny,
  obszarPobrania,
  type DzialkaGis,
} from '@/gis/uklad';
import { ORIGIN } from './pomocnicze-gis';

/** Rozpakowanie `Wynik` w testach. */
function ok<T>(w: { ok: true; wartosc: T } | { ok: false; blad: unknown }): T {
  if (!w.ok) throw new Error(String(w.blad));
  return w.wartosc;
}

const bezOrigin: DzialkaGis = {
  boundary: [
    [0, 0],
    [1000, 0],
    [0, 1000],
  ],
};
const origin = fc.tuple(
  fc.integer({ min: 100_000_000, max: 900_000_000 }),
  fc.integer({ min: 100_000_000, max: 900_000_000 }),
);
const lokalny = fc.tuple(
  fc.integer({ min: -10_000_000, max: 10_000_000 }),
  fc.integer({ min: -10_000_000, max: 10_000_000 }),
);

describe('mmZTekstu', () => {
  it.each([
    ['637928.125', 637928125],
    ['0.001', 1],
    ['12', 12000],
    ['1.5', 1500],
    ['-1.5', -1500],
    ['+2.250', 2250],
    [' 7.000 ', 7000],
    ['0.0005', 1],
    ['-0.0005', -1],
    ['0.0004999', 0],
    ['0.1235', 124],
    ['0.1234', 123],
    ['2.9995', 3000],
    ['-2.9995', -3000],
    ['0.12349999999', 123],
  ])('%s → %d mm', (tekst, oczekiwane) => {
    expect(ok(mmZTekstu(tekst))).toBe(oczekiwane);
  });

  it('nigdy nie zwraca -0', () => {
    for (const t of ['-0', '-0.000', '-0.0004', '-0.00049', '0.0']) {
      expect(Object.is(ok(mmZTekstu(t)), 0)).toBe(true);
    }
  });

  it.each([
    '',
    ' ',
    '1,5',
    '1e3',
    '.5',
    '5.',
    '--1',
    'abc',
    '1 2',
    '1.2.3',
    '1234567890123',
    'NaN',
  ])('odrzuca %j', (tekst) => {
    expect(mmZTekstu(tekst).ok).toBe(false);
  });

  it('tam i z powrotem: mmZTekstu(formatM(n)) = n', () => {
    fc.assert(
      fc.property(fc.integer({ min: -999_999_999_999, max: 999_999_999_999 }), (n) => {
        expect(ok(mmZTekstu(formatM(n)))).toBe(n);
      }),
      { numRuns: 500 },
    );
  });

  it('więcej miejsc: połówki od zera, decyduje czwarta cyfra', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 999_999_999 }),
        fc.boolean(),
        fc.integer({ min: 0, max: 9 }),
        fc.string({ unit: fc.constantFrom('0', '1', '5', '9'), maxLength: 6 }),
        (modul, ujemna, cyfra, ogon) => {
          const tekst = `${ujemna ? '-' : ''}${formatM(modul)}${cyfra}${ogon}`;
          const oczekiwane = (ujemna ? -1 : 1) * (modul + (cyfra >= 5 ? 1 : 0));
          expect(ok(mmZTekstu(tekst))).toBe(oczekiwane + 0);
          expect(Object.is(ok(mmZTekstu(tekst)), -0)).toBe(false);
        },
      ),
    );
  });
});

describe('formatM', () => {
  it.each([
    [0, '0.000'],
    [1, '0.001'],
    [-1, '-0.001'],
    [1000, '1.000'],
    [-12_345, '-12.345'],
    [637_928_125, '637928.125'],
  ])('%d mm → %s', (mm, tekst) => {
    expect(formatM(mm)).toBe(tekst);
  });

  it('niecałkowite mm to błąd programisty', () => {
    expect(() => formatM(1.5)).toThrow(RangeError);
    expect(() => formatM(Number.NaN)).toThrow(RangeError);
  });
});

describe('na2180 / naLokalny', () => {
  const site: DzialkaGis = { ...bezOrigin, origin2180: ORIGIN };

  it('przykład: dodanie i odjęcie origin2180', () => {
    expect(ok(na2180([1000, -2000], site))).toEqual([637929125, 487121456]);
    expect(ok(naLokalny([637929125, 487121456], site))).toEqual([1000, -2000]);
    expect(ok(naLokalny(ORIGIN, site))).toEqual([0, 0]);
  });

  it('tam i z powrotem: naLokalny(na2180(p)) = p, także w drugą stronę', () => {
    fc.assert(
      fc.property(lokalny, origin, (p, o) => {
        const s: DzialkaGis = { ...bezOrigin, origin2180: o };
        expect(ok(naLokalny(ok(na2180(p, s)), s))).toEqual(p);
        const w = ok(na2180(p, s));
        expect(ok(na2180(ok(naLokalny(w, s)), s))).toEqual(w);
      }),
      { numRuns: 500 },
    );
  });

  it('przesunięcie: przesunięcie punktu o d przesuwa wynik o d', () => {
    fc.assert(
      fc.property(
        lokalny,
        origin,
        fc.integer({ min: -5000, max: 5000 }),
        fc.integer({ min: -5000, max: 5000 }),
        (p, o, dx, dy) => {
          const s: DzialkaGis = { ...bezOrigin, origin2180: o };
          const a = ok(na2180(p, s));
          const b = ok(na2180([p[0] + dx, p[1] + dy], s));
          expect([b[0] - a[0], b[1] - a[1]]).toEqual([dx, dy]);
        },
      ),
    );
  });

  it('wynik zawsze jest całkowity i bez -0', () => {
    const w = ok(na2180([-0, -0], { ...bezOrigin, origin2180: [0, 0] }));
    expect(Object.is(w[0], 0) && Object.is(w[1], 0)).toBe(true);
    const l = ok(naLokalny([5, 5], { ...bezOrigin, origin2180: [5, 5] }));
    expect(Object.is(l[0], 0) && Object.is(l[1], 0)).toBe(true);
  });

  it('działka bez origin2180: błąd z podpowiedzią importu z ULDK', () => {
    for (const w of [
      na2180([0, 0], bezOrigin),
      naLokalny([0, 0], bezOrigin),
      obszarPobrania(bezOrigin),
    ]) {
      expect(w.ok).toBe(false);
      if (!w.ok) expect(w.blad).toContain('Zaimportuj granicę z ULDK');
    }
  });

  it('niecałkowite współrzędne i origin to błąd, nie wyjątek', () => {
    expect(na2180([0.5, 0], site).ok).toBe(false);
    expect(naLokalny([0, Number.NaN], site).ok).toBe(false);
    expect(na2180([0, 0], { ...bezOrigin, origin2180: [1.5, 0] }).ok).toBe(false);
  });
});

describe('obszarPobrania', () => {
  const prostokat: DzialkaGis = {
    boundary: [
      [0, 0],
      [30_000, 0],
      [30_000, 20_000],
      [0, 20_000],
    ],
    origin2180: ORIGIN,
  };

  it('przykład: obwiednia + 20 m, wyrównana na zewnątrz do 2 m', () => {
    expect(ok(obszarPobrania(prostokat))).toEqual({
      minWschod: 637_908_000,
      minPolnoc: 487_102_000,
      maxWschod: 637_980_000,
      maxPolnoc: 487_164_000,
    });
  });

  it('margines 0 i krok 1: dokładna obwiednia', () => {
    expect(ok(obszarPobrania(prostokat, 0, 1))).toEqual({
      minWschod: 637_928_125,
      minPolnoc: 487_123_456,
      maxWschod: 637_958_125,
      maxPolnoc: 487_143_456,
    });
  });

  it('granica: obszar zawiera obwiednię z marginesem i jest ciaśniejszy niż o krok', () => {
    const wsp = fc.integer({ min: -10_000_000, max: 10_000_000 });
    fc.assert(
      fc.property(
        fc.array(fc.tuple(wsp, wsp), { minLength: 1, maxLength: 8 }),
        fc.tuple(
          fc.integer({ min: -5_000_000, max: 900_000_000 }),
          fc.integer({ min: -5_000_000, max: 900_000_000 }),
        ),
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 1, max: 5000 }),
        (boundary, o, margines, krok) => {
          const w = ok(obszarPobrania({ boundary, origin2180: o }, margines, krok));
          const xs = boundary.map((p) => p[0] + o[0]);
          const ys = boundary.map((p) => p[1] + o[1]);
          const [a, b, c, d] = [
            Math.min(...xs) - margines,
            Math.min(...ys) - margines,
            Math.max(...xs) + margines,
            Math.max(...ys) + margines,
          ];
          for (const v of Object.values(w)) {
            expect(v % krok === 0).toBe(true);
            expect(Object.is(v, -0)).toBe(false);
          }
          expect(w.minWschod).toBeLessThanOrEqual(a);
          expect(a - w.minWschod).toBeLessThan(krok);
          expect(w.minPolnoc).toBeLessThanOrEqual(b);
          expect(b - w.minPolnoc).toBeLessThan(krok);
          expect(w.maxWschod).toBeGreaterThanOrEqual(c);
          expect(w.maxWschod - c).toBeLessThan(krok);
          expect(w.maxPolnoc).toBeGreaterThanOrEqual(d);
          expect(w.maxPolnoc - d).toBeLessThan(krok);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('zerowy obszar w zerze nie daje -0', () => {
    const w = ok(obszarPobrania({ boundary: [[0, 0]], origin2180: [0, 0] }, 0, 2000));
    expect(Object.values(w).every((v) => Object.is(v, 0))).toBe(true);
  });

  it('błędne parametry i dane to błędy, nie wyjątki', () => {
    expect(obszarPobrania(prostokat, -1).ok).toBe(false);
    expect(obszarPobrania(prostokat, 1.5).ok).toBe(false);
    expect(obszarPobrania(prostokat, 0, 0).ok).toBe(false);
    expect(obszarPobrania(prostokat, 0, 0.5).ok).toBe(false);
    expect(obszarPobrania({ ...prostokat, boundary: [] }).ok).toBe(false);
    expect(obszarPobrania({ ...prostokat, boundary: [[0.5, 0]] }).ok).toBe(false);
    expect(obszarPobrania({ ...prostokat, origin2180: [Number.MAX_SAFE_INTEGER, 0] }).ok).toBe(
      false,
    );
  });
});
