import { describe, expect, it } from 'vitest';
import {
  czyPrzelotKadru,
  pozycjaPrzelotu,
  wygladz,
  WZNIESIENIE_START_STOPNIE,
} from '@/scena3d/przelotKadru';

describe('przelot do kadru „Obejrzyj w 3D” (E23-16)', () => {
  it('włącza się od jakości „Średnia” wzwyż i tylko bez ograniczenia ruchu', () => {
    expect([0, 1, 2].map((p) => czyPrzelotKadru(p, false))).toEqual([true, true, true]);
    expect(czyPrzelotKadru(3, false)).toBe(false);
    expect([0, 1, 2, 3].some((p) => czyPrzelotKadru(p, true))).toBe(false);
  });

  it('wygładzenie: 0 → 0, 1 → 1, monotoniczne, poza zakresem przycięte', () => {
    expect(wygladz(0)).toBe(0);
    expect(wygladz(1)).toBe(1);
    expect(wygladz(-3)).toBe(0);
    expect(wygladz(7)).toBe(1);
    expect(wygladz(0.25)).toBeLessThan(wygladz(0.5));
  });

  const koniec = [3, 1.6, 20] as const;
  const cel = [3, 0, 8] as const;

  it('kończy dokładnie w kadrze od drogi', () => {
    expect(pozycjaPrzelotu(koniec, cel, 1)).toEqual([3, 1.6, 20]);
    expect(pozycjaPrzelotu(koniec, cel, 5)).toEqual([3, 1.6, 20]);
  });

  it('startuje z boku i z góry, ze stałym promieniem poziomym od celu', () => {
    const start = pozycjaPrzelotu(koniec, cel, 0);
    expect(start[1]).toBeCloseTo(12 * Math.tan((WZNIESIENIE_START_STOPNIE * Math.PI) / 180), 6);
    expect(start[1]).toBeGreaterThan(koniec[1]);
    expect(start[0]).not.toBeCloseTo(koniec[0], 1);
    for (const t of [0, 0.3, 0.7, 0.99]) {
      const p = pozycjaPrzelotu(koniec, cel, t);
      expect(Math.hypot(p[0] - cel[0], p[2] - cel[2])).toBeCloseTo(12, 6);
      expect(p[1]).toBeGreaterThanOrEqual(koniec[1] - 1e-9);
    }
  });

  it('wysokość maleje monotonicznie', () => {
    let poprzednia = Infinity;
    for (let i = 0; i <= 10; i++) {
      const y = pozycjaPrzelotu(koniec, cel, i / 10)[1];
      expect(y).toBeLessThanOrEqual(poprzednia + 1e-9);
      poprzednia = y;
    }
  });
});
