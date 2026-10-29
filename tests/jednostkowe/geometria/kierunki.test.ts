import { describe, expect, it } from 'vitest';
import { azymut, kierunek, opisyBokow } from '@/geometria/kierunki';
import type { Wielokat } from '@/geometria/wielokat';
import { projektDemo } from '@/projekt/demo';

const DEMO = projektDemo().site.boundary;

const L: Wielokat = [
  [0, 0],
  [20_000, 0],
  [20_000, 10_000],
  [10_000, 10_000],
  [10_000, 30_000],
  [0, 30_000],
];

describe('azymut i kierunek', () => {
  it('north = 0: oś +y to północ, +x to wschód', () => {
    expect(azymut([0, 1], 0)).toBe(0);
    expect(azymut([1, 0], 0)).toBe(90);
    expect(azymut([0, -1], 0)).toBe(180);
    expect(azymut([-1, 0], 0)).toBe(270);
  });

  it('north = 90°: północ wskazuje oś +x (ADR-004, zgodnie z zegarem)', () => {
    expect(azymut([1, 0], 9000)).toBe(0);
    expect(azymut([0, 1], 9000)).toBe(270);
    expect(azymut([0, -1], 9000)).toBe(90);
  });

  it('róża 8 wiatrów, granice sektorów', () => {
    expect(kierunek(0)).toBe('N');
    expect(kierunek(22.4)).toBe('N');
    expect(kierunek(22.5)).toBe('NE');
    expect(kierunek(359)).toBe('N');
    expect(kierunek(337.5)).toBe('N');
    expect(kierunek(337.4)).toBe('NW');
    expect(kierunek(180)).toBe('S');
    expect(kierunek(-90)).toBe('W');
  });
});

describe('opisyBokow', () => {
  it('działka demo: droga od południa, pozostałe boki wschodni, północny, zachodni', () => {
    const opisy = opisyBokow(DEMO, 0, 0);
    expect(opisy.map((o) => o.nazwa)).toEqual([
      'granica od drogi',
      'granica wschodnia',
      'granica północna',
      'granica zachodnia',
    ]);
    expect(opisy[0]).toMatchObject({ kierunek: 'S', przyDrodze: true });
  });

  it('ta sama działka obiegana zgodnie z zegarem daje te same kierunki', () => {
    const odwrocona = [...DEMO].reverse();
    // Po odwróceniu bok i (a→b) to dawny bok (n − 2 − i) — porównujemy zbiory kierunków.
    expect(
      opisyBokow(odwrocona, 0)
        .map((o) => o.kierunek)
        .sort(),
    ).toEqual(['E', 'N', 'S', 'W']);
  });

  it('obrót północy o 90°: boki zmieniają nazwy', () => {
    expect(opisyBokow(DEMO, 9000).map((o) => o.kierunek)).toEqual(['E', 'N', 'W', 'S']);
  });

  it('L: dwa boki o tym samym kierunku dostają numery', () => {
    expect(opisyBokow(L, 0).map((o) => o.nazwa)).toEqual([
      'granica południowa',
      'granica wschodnia (1)',
      'granica północna (1)',
      'granica wschodnia (2)',
      'granica północna (2)',
      'granica zachodnia',
    ]);
  });

  it('rzeczownik „ściana” (ADR-020): ten sam algorytm nazw dla ścian budynku', () => {
    expect(opisyBokow(L, 0, undefined, 'ściana').map((o) => o.nazwa)).toEqual([
      'ściana południowa',
      'ściana wschodnia (1)',
      'ściana północna (1)',
      'ściana wschodnia (2)',
      'ściana północna (2)',
      'ściana zachodnia',
    ]);
    expect(opisyBokow(DEMO, 0, 0, 'ściana')[0]?.nazwa).toBe('ściana od drogi');
  });

  it('bok ukośny: kierunek pośredni', () => {
    const trojkat: Wielokat = [
      [0, 0],
      [10_000, 0],
      [0, 10_000],
    ];
    expect(opisyBokow(trojkat, 0)[1]?.nazwa).toBe('granica północno-wschodnia');
  });
});
