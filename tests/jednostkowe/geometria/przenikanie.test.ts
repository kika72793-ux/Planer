import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { oporWarstwy, sumaOporow, wspolczynnikU, type WarstwaU } from '@/geometria/przenikanie';
import przypadki from './przenikanie.oczekiwane.json';

// Tablica `przenikanie.oczekiwane.json` pochodzi z niezależnego skryptu `przenikanie-licz.py`
// (fractions.Fraction, bez kodu aplikacji).

describe('oporWarstwy', () => {
  it('d/λ jako ułamek nieskracalny (m²·K/W)', () => {
    // 100 mm / 40 mW/(m·K) = 100/40 = 5/2 m²·K/W
    expect(oporWarstwy(100, 40)).toEqual({ licznik: 5n, mianownik: 2n });
    // 3/7 — już nieskracalny
    expect(oporWarstwy(3, 7)).toEqual({ licznik: 3n, mianownik: 7n });
  });

  it('odrzuca dane spoza zakresu (błąd programisty)', () => {
    for (const zle of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => oporWarstwy(zle, 40)).toThrow(RangeError);
      expect(() => oporWarstwy(100, zle)).toThrow(RangeError);
    }
  });
});

describe('sumaOporow', () => {
  it('pusta lista = 0', () => {
    expect(sumaOporow([])).toEqual({ licznik: 0n, mianownik: 1n });
  });

  it('1/3 + 1/6 = 1/2 (bez błędu zmiennoprzecinkowego)', () => {
    // d/λ: 1/3 + 1/6 = 2/6 + 1/6 = 3/6 = 1/2
    const w = [
      { gruboscMm: 1, lambdaMW: 3 },
      { gruboscMm: 1, lambdaMW: 6 },
    ];
    expect(sumaOporow(w)).toEqual({ licznik: 1n, mianownik: 2n });
  });
});

describe('wspolczynnikU — przykłady liczone ręcznie', () => {
  it('bez rs → null', () => {
    expect(wspolczynnikU([{ gruboscMm: 100, lambdaMW: 40 }])).toBeNull();
    expect(wspolczynnikU([], undefined)).toBeNull();
  });

  it('jedna warstwa: R = 5/2 + 1700/10000 = 2,67; U = 1000/2,67 = 374,53… → 375', () => {
    // d/λ = 100/40 = 2,5; rs = 1700·10⁻⁴ = 0,17; R = 2,67 m²K/W;
    // U = 1000/2,67 = 374,531… mW/(m²K) → 375; R = 26 700 · 10⁻⁴
    expect(wspolczynnikU([{ gruboscMm: 100, lambdaMW: 40 }], 1700)).toEqual({
      uMW: 375,
      rDziesiecioTysiecznych: 26_700,
    });
  });

  it('zaokrąglenie połówkowo w górę', () => {
    // 1 mm / 8 mW/(m·K) = 0,125; rs = 1·10⁻⁴ → R = 0,1251 (R·10⁴ = 1251);
    // U = 1000 / 0,1251 = 7993,6… → 7994
    expect(wspolczynnikU([{ gruboscMm: 1, lambdaMW: 8 }], 1)).toEqual({
      uMW: 7994,
      rDziesiecioTysiecznych: 1251,
    });
    // 1/2000 + 1/10⁴ = 0,0006 → R·10⁴ = 6; U = 1000/0,0006 = 1 666 666,67 → 1 666 667
    expect(wspolczynnikU([{ gruboscMm: 1, lambdaMW: 2000 }], 1)).toEqual({
      uMW: 1_666_667,
      rDziesiecioTysiecznych: 6,
    });
    // dokładna połówka w R: 3/20000 + 1/10⁴ = 5/20000 = 0,00025 → R·10⁴ = 2,5 → 3 (w górę)
    expect(wspolczynnikU([{ gruboscMm: 3, lambdaMW: 20_000 }], 1)?.rDziesiecioTysiecznych).toBe(3);
    // dokładna połówka w U: rs = 256·10⁻⁴ → R = 0,0256; U = 1000/0,0256 = 39 062,5 → 39 063
    expect(wspolczynnikU([], 256)?.uMW).toBe(39_063);
  });

  it('U dokładne: R = 1 → 1000', () => {
    // 500/1000 = 0,5; rs = 5000·10⁻⁴ = 0,5; R = 1; U = 1000
    expect(wspolczynnikU([{ gruboscMm: 500, lambdaMW: 1000 }], 5000)).toEqual({
      uMW: 1000,
      rDziesiecioTysiecznych: 10_000,
    });
  });

  it('trzy warstwy: 1/3·3 + 1 = 2 → U = 500', () => {
    // trzy warstwy po 1/3 = 1; rs = 10000·10⁻⁴ = 1; R = 2; U = 500
    const w = Array.from({ length: 3 }, () => ({ gruboscMm: 1, lambdaMW: 3 }));
    expect(wspolczynnikU(w, 10_000)).toEqual({ uMW: 500, rDziesiecioTysiecznych: 20_000 });
  });

  it('pusta lista warstw z rs: R = rs', () => {
    // R = 0,5 → U = 2000
    expect(wspolczynnikU([], 5000)).toEqual({ uMW: 2000, rDziesiecioTysiecznych: 5000 });
  });

  it('U > 0 dla realistycznych przegród; skrajny R > 2000 m²·K/W daje 0', () => {
    // 12 × 2000 mm / 1 mW/(m·K) = 24 000 m²·K/W → U = 1000/24000 = 0,04 → 0
    const w = Array.from({ length: 12 }, () => ({ gruboscMm: 2000, lambdaMW: 1 }));
    expect(wspolczynnikU(w, 1)?.uMW).toBe(0);
  });

  it('odrzuca rs ≤ 0, ułamkowe i niezwykłe warstwy', () => {
    const w = [{ gruboscMm: 100, lambdaMW: 40 }];
    expect(() => wspolczynnikU(w, 0)).toThrow(RangeError);
    expect(() => wspolczynnikU(w, 1.5)).toThrow(RangeError);
    expect(() => wspolczynnikU([{ gruboscMm: 0, lambdaMW: 40 }], 1)).toThrow(RangeError);
  });
});

describe('wspolczynnikU — tablica z niezależnego skryptu', () => {
  it('30 przegród', () => {
    expect(przypadki).toHaveLength(30);
    for (const p of przypadki) {
      expect(wspolczynnikU(p.warstwy, p.rs)).toEqual({
        uMW: p.uMW,
        rDziesiecioTysiecznych: p.rDziesiecioTysiecznych,
      });
    }
  });

  it('tablica obejmuje warstwę 1 mm, λ 1 i 5000 oraz 12 warstw', () => {
    const wszystkie = przypadki.flatMap((p) => p.warstwy);
    expect(wszystkie.some((x) => x.gruboscMm === 1)).toBe(true);
    expect(wszystkie.some((x) => x.lambdaMW === 1)).toBe(true);
    expect(wszystkie.some((x) => x.lambdaMW === 5000)).toBe(true);
    expect(przypadki.some((p) => p.warstwy.length === 12)).toBe(true);
  });
});

const warstwaArb = fc.record({
  gruboscMm: fc.integer({ min: 1, max: 2000 }),
  lambdaMW: fc.integer({ min: 1, max: 5000 }),
});
const warstwyArb = fc.array(warstwaArb, { minLength: 1, maxLength: 12 });
const rsArb = fc.integer({ min: 1, max: 100_000 });

describe('wspolczynnikU — własności', () => {
  it('wynik całkowity, U ≥ 0 (U = 0 tylko przy R > 2000 m²·K/W), R ≥ rs', () => {
    fc.assert(
      fc.property(warstwyArb, rsArb, (w, rs) => {
        const wynik = wspolczynnikU(w, rs);
        expect(wynik).not.toBeNull();
        expect(Number.isSafeInteger(wynik?.uMW)).toBe(true);
        expect(wynik?.uMW).toBeGreaterThanOrEqual(0);
        // U < 0,5 mW/(m²·K) ⇔ R > 2000 m²·K/W (R·10⁴ > 2·10⁷); poniżej tego U > 0
        if (wynik?.uMW === 0)
          expect(wynik.rDziesiecioTysiecznych).toBeGreaterThanOrEqual(20_000_000);
        expect(wynik?.rDziesiecioTysiecznych).toBeGreaterThanOrEqual(rs);
      }),
    );
  });

  it('dodanie warstwy nigdy nie zwiększa U', () => {
    fc.assert(
      fc.property(warstwyArb, warstwaArb, rsArb, (w, dodatkowa, rs) => {
        const przed = wspolczynnikU(w, rs)?.uMW ?? 0;
        const po = wspolczynnikU([...w, dodatkowa], rs)?.uMW ?? Infinity;
        expect(po).toBeLessThanOrEqual(przed);
      }),
    );
  });

  it('grubsza warstwa nie zwiększa U, wyższe λ nie zmniejsza U', () => {
    fc.assert(
      fc.property(warstwyArb, rsArb, fc.integer({ min: 1, max: 500 }), (w, rs, ile) => {
        const [pierwsza, ...reszta] = w as [WarstwaU, ...WarstwaU[]];
        const bazowe = wspolczynnikU(w, rs)?.uMW ?? 0;
        const grubsza =
          wspolczynnikU([{ ...pierwsza, gruboscMm: pierwsza.gruboscMm + ile }, ...reszta], rs)
            ?.uMW ?? Infinity;
        const lepszaLambda =
          wspolczynnikU([{ ...pierwsza, lambdaMW: pierwsza.lambdaMW + ile }, ...reszta], rs)?.uMW ??
          0;
        expect(grubsza).toBeLessThanOrEqual(bazowe);
        expect(lepszaLambda).toBeGreaterThanOrEqual(bazowe);
      }),
    );
  });

  it('kolejność warstw nie zmienia wyniku (ani sumy R)', () => {
    fc.assert(
      fc.property(
        fc
          .tuple(warstwyArb, rsArb)
          .chain(([w, rs]) =>
            fc.tuple(
              fc.constant(w),
              fc.shuffledSubarray(w, { minLength: w.length, maxLength: w.length }),
              fc.constant(rs),
            ),
          ),
        ([w, przemieszane, rs]) => {
          expect(wspolczynnikU(przemieszane, rs)).toEqual(wspolczynnikU(w, rs));
          expect(sumaOporow(przemieszane)).toEqual(sumaOporow(w));
        },
      ),
    );
  });

  it('zaokrąglanie deterministyczne: |U − 1000/R| ≤ 1/2 (arytmetyka wymierna)', () => {
    fc.assert(
      fc.property(warstwyArb, rsArb, (w, rs) => {
        const wynik = wspolczynnikU(w, rs);
        const r = sumaOporow(w);
        // R = (rl·10⁴ + rs·rm) / (rm·10⁴); U = 1000·rm·10⁴ / (rl·10⁴ + rs·rm)
        const licz = r.licznik * 10_000n + BigInt(rs) * r.mianownik;
        const mian = r.mianownik * 10_000n;
        const u = BigInt(wynik?.uMW ?? 0);
        // 2·|u·licz − 1000·mian| ≤ licz (różnica ≤ 1/2 jednostki U), z włączoną górną połówką
        const roznica = 2n * (u * licz - 1000n * mian);
        expect(roznica <= licz).toBe(true);
        expect(roznica > -licz).toBe(true);
        expect(wspolczynnikU(w, rs)).toEqual(wynik);
      }),
    );
  });
});
