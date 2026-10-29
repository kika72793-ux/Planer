import { describe, expect, it } from 'vitest';
import { wychylenieJoysticka } from '@/ui/joystick';

const S = { x: 100, y: 100 };
const R = 60;
const w = (x: number, y: number) => wychylenieJoysticka(S, { x, y }, R, 0.1);

describe('wychylenieJoysticka', () => {
  it('środek i martwa strefa (10 % promienia) dają zero', () => {
    expect(w(100, 100)).toEqual([0, 0]);
    expect(w(100 + 6, 100)).toEqual([0, 0]);
    expect(w(100, 100 - 5)).toEqual([0, 0]);
  });
  it('tuż za martwą strefą wychylenie jest małe, rośnie liniowo bez skoku', () => {
    const [x] = w(100 + 6.6, 100);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(0.02);
    expect(w(130, 100)[0]).toBeCloseTo((0.5 - 0.1) / 0.9, 10);
  });
  it('nasyca się na promieniu i dalej', () => {
    expect(w(160, 100)).toEqual([1, 0]);
    const [x, y] = w(1000, 100);
    expect([x, y]).toEqual([1, 0]);
  });
  it('kierunki: w górę ekranu = naprzód (+y), w prawo = +x', () => {
    expect(w(100, 40)[1]).toBe(1);
    expect(w(100, 160)[1]).toBe(-1);
    expect(w(40, 100)[0]).toBe(-1);
    expect(w(160, 100)[0]).toBe(1);
    const [x, y] = w(100 + 300, 100 - 300);
    expect(x).toBeCloseTo(Math.SQRT1_2, 10);
    expect(y).toBeCloseTo(Math.SQRT1_2, 10);
  });
  it('nieprawidłowy promień lub punkt daje zero', () => {
    expect(wychylenieJoysticka(S, { x: 130, y: 100 }, 0)).toEqual([0, 0]);
    expect(wychylenieJoysticka(S, { x: NaN, y: 100 }, R)).toEqual([0, 0]);
  });
  it('własność: długość ≤ 1 dla siatki punktów i martwych stref', () => {
    for (const m of [0, 0.1, 0.5, 0.99]) {
      for (let x = -400; x <= 400; x += 23) {
        for (let y = -400; y <= 400; y += 29) {
          const [a, b] = wychylenieJoysticka(S, { x: 100 + x, y: 100 + y }, R, m);
          expect(Math.hypot(a, b)).toBeLessThanOrEqual(1 + 1e-12);
          expect(Math.abs(a)).toBeLessThanOrEqual(1);
          expect(Math.abs(b)).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
