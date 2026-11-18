import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lancuchWymiarow, znacznikiLancucha } from '@/widok2d/lancuchWymiarow';

// E23-09a: łańcuch wymiarów ściany — suma odcinków = długość ściany (mm całkowite).

const suma = (a: readonly number[]) => a.reduce((s, x) => s + x, 0);

describe('lancuchWymiarow', () => {
  it('bez otworów: jeden odcinek równy ścianie', () => {
    expect(lancuchWymiarow({ dlugosc: 10_000 }, [])).toEqual([10_000]);
  });
  it('przerwy i otwory na przemian (ręcznie)', () => {
    expect(
      lancuchWymiarow({ dlugosc: 10_000 }, [
        { at: 6500, width: 1200 },
        { at: 1000, width: 1000 },
      ]),
    ).toEqual([1000, 1000, 4500, 1200, 2300]);
  });
  it('otwór przy narożniku i na końcu ściany nie daje zerowych przerw', () => {
    expect(
      lancuchWymiarow({ dlugosc: 5000 }, [
        { at: 0, width: 900 },
        { at: 4000, width: 1000 },
      ]),
    ).toEqual([900, 3100, 1000]);
  });
  it('otwory stykające się: bez przerwy między nimi', () => {
    expect(
      lancuchWymiarow({ dlugosc: 4000 }, [
        { at: 1000, width: 500 },
        { at: 1500, width: 500 },
      ]),
    ).toEqual([1000, 500, 500, 2000]);
  });
  it('ściana ukośna: długość niecałkowita zaokrąglona do 1 mm, odcinki całkowite', () => {
    const l = lancuchWymiarow({ dlugosc: 7071.0678 }, [{ at: 2000, width: 1000 }]);
    expect(l).toEqual([2000, 1000, 4071]);
    expect(l.every(Number.isInteger)).toBe(true);
  });
  it('otwór wystający poza ścianę lub nachodzący na poprzedni jest przycinany', () => {
    expect(
      lancuchWymiarow({ dlugosc: 3000 }, [
        { at: 500, width: 1000 },
        { at: 1000, width: 1000 },
        { at: 2800, width: 600 },
      ]),
    ).toEqual([500, 1000, 500, 800, 200]);
  });

  it('własność: dla losowych otworów suma odcinków = długość ściany, odcinki całkowite i dodatnie', () => {
    const przypadek = fc.integer({ min: 1000, max: 30_000 }).chain((dlugosc) =>
      fc.tuple(
        fc.constant(dlugosc),
        fc.array(
          fc.record({
            at: fc.integer({ min: 0, max: dlugosc }),
            width: fc.integer({ min: 1, max: 3000 }),
          }),
          { maxLength: 8 },
        ),
      ),
    );
    fc.assert(
      fc.property(przypadek, ([dlugosc, otwory]) => {
        const l = lancuchWymiarow({ dlugosc }, otwory);
        expect(suma(l)).toBe(dlugosc);
        expect(l.every((x) => Number.isInteger(x) && x > 0)).toBe(true);
        const z = znacznikiLancucha(l);
        expect(z[0]).toBe(0);
        expect(z[z.length - 1]).toBe(dlugosc);
      }),
      { numRuns: 300 },
    );
  });
  it('własność: kolejność otworów nie ma znaczenia', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 20 }), { minLength: 1, maxLength: 6 }),
        (n) => {
          const otwory = n.map((x, i) => ({ at: i * 1500 + x * 10, width: 800 }));
          expect(lancuchWymiarow({ dlugosc: 12_000 }, [...otwory].reverse())).toEqual(
            lancuchWymiarow({ dlugosc: 12_000 }, otwory),
          );
        },
      ),
    );
  });
});
