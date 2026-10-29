import { describe, expect, it } from 'vitest';
import { kolorLiniowy, KOLORY, KOLORY_LINIOWE } from '@/scena3d/materialy';
import {
  BudowniczySiatki,
  liczbaTrojkatow,
  obwiedniaSiatki,
  pudelko,
  szyj,
  type V3,
} from '@/scena3d/siatka';
import {
  przeciecia,
  przytnijDoWypuklego,
  triangulacja,
  zjednocLiczby,
} from '@/scena3d/wielokaty2d';
import { trojkaty } from './pomocnicze-modele';

const bezZmian = ([x, y, h]: V3): [number, number, number] => [x / 1000, h / 1000, -y / 1000 + 0];
const KOLOR = [0.5, 0.25, 0.125] as const;

describe('materialy', () => {
  it('sRGB → liniowy: biel, czerń i punkt załamania', () => {
    expect(kolorLiniowy('#ffffff')).toEqual([1, 1, 1]);
    expect(kolorLiniowy('#000000')).toEqual([0, 0, 0]);
    const [r] = kolorLiniowy('#0a0a0a');
    expect(r).toBeCloseTo(10 / 255 / 12.92, 6);
    expect(kolorLiniowy('#808080')[0]).toBeCloseTo(0.2158605, 6);
  });
  it('odrzuca zły zapis koloru', () => {
    expect(() => kolorLiniowy('czerwony')).toThrow('#rrggbb');
  });
  it('każdy kolor ma liniową postać', () => {
    for (const nazwa of Object.keys(KOLORY) as (keyof typeof KOLORY)[]) {
      expect(KOLORY_LINIOWE[nazwa]).toEqual(kolorLiniowy(KOLORY[nazwa]));
    }
  });
});

describe('BudowniczySiatki', () => {
  it('dobiera obieg trójkąta do oczekiwanej normalnej i pomija zerowe', () => {
    const b = new BudowniczySiatki(bezZmian);
    // Trójkąt w płaszczyźnie z = 0 zwrócony w górę (+h), podany „w złą stronę”.
    b.trojkat('sciany', [0, 0, 0], [0, 1000, 0], [1000, 0, 0], KOLOR, [0, 0, 1]);
    b.trojkat('sciany', [0, 0, 0], [1000, 0, 0], [0, 1000, 0], KOLOR, [0, 0, 1]);
    b.trojkat('sciany', [0, 0, 0], [1000, 0, 0], [2000, 0, 0], KOLOR, [0, 0, 1]);
    expect(b.liczbaTrojkatow()).toBe(2);
    const s = b.zbuduj();
    const [t1, t2] = trojkaty(s);
    // Obie postacie dają ten sam obieg.
    expect(t1).toEqual(t2);
    // Normalna (w układzie sceny) skierowana do góry: +y.
    const [a, c, d] = t1 as [V3, V3, V3];
    const n = (c[2] - a[2]) * (d[0] - a[0]) - (c[0] - a[0]) * (d[2] - a[2]);
    expect(n).toBeGreaterThan(0);
  });

  it('czworokąt to dwa trójkąty; części mają zakresy i kolejność pierwszego użycia', () => {
    const b = new BudowniczySiatki(bezZmian);
    b.czworokat('dach', [0, 0, 0], [1000, 0, 0], [1000, 1000, 0], [0, 1000, 0], KOLOR, [0, 0, 1]);
    b.trojkat('szyby', [0, 0, 0], [1000, 0, 0], [0, 0, 1000], KOLOR, [0, -1, 0]);
    b.trojkat('dach', [0, 0, 0], [0, 1000, 0], [0, 0, 1000], KOLOR, [-1, 0, 0]);
    const s = b.zbuduj();
    expect(s.czesci).toEqual([
      { nazwa: 'dach', od: 0, liczba: 3 },
      { nazwa: 'szyby', od: 3, liczba: 1 },
    ]);
    expect(liczbaTrojkatow(s)).toBe(4);
    expect(s.pozycje).toBeInstanceOf(Float32Array);
    expect(s.pozycje.length).toBe(36);
    expect(s.kolory.length).toBe(36);
    expect([...s.kolory.slice(0, 3)]).toEqual([0.5, 0.25, 0.125]);
  });

  it('obwiednia całej siatki, części i pustej siatki', () => {
    const b = new BudowniczySiatki(bezZmian);
    b.trojkat('dach', [0, 0, 0], [2000, 0, 0], [0, 0, 3000], KOLOR, [0, -1, 0]);
    b.trojkat('szyby', [0, 0, 0], [1000, 0, 0], [0, 0, 500], KOLOR, [0, -1, 0]);
    const s = b.zbuduj();
    expect(obwiedniaSiatki(s)).toEqual({ min: [0, 0, 0], max: [2, 3, 0] });
    expect(obwiedniaSiatki(s, 'szyby').max).toEqual([1, 0.5, 0]);
    expect(obwiedniaSiatki(s, 'slupy')).toEqual({ min: [0, 0, 0], max: [0, 0, 0] });
  });

  it('pudełko: boki, wybór boków i górna ściana', () => {
    const rogi = [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ] as const;
    const b = new BudowniczySiatki(bezZmian);
    pudelko(b, 'slupy', KOLOR, rogi, 0, 1000);
    expect(b.liczbaTrojkatow()).toBe(8);
    pudelko(b, 'slupy', KOLOR, rogi, 0, 1000, { boki: [0, 2], gora: true });
    expect(b.liczbaTrojkatow()).toBe(8 + 6);
  });
});

describe('szyj', () => {
  const lancuch = (x: number, hs: number[]) => hs.map((h) => ({ p: [x, 0, h] as V3, t: h }));
  it('wszystkie punkty obu łańcuchów są wierzchołkami; równe parametry zamykają czworokąt', () => {
    const b = new BudowniczySiatki(bezZmian);
    szyj(
      b,
      'sciany',
      lancuch(0, [0, 1000, 2000]),
      lancuch(1000, [0, 2000, 3000]),
      KOLOR,
      [0, -1, 0],
    );
    // (A0..A2) × (B0..B2): trójkąt, czworokąt przy równym parametrze (2), trójkąt z B
    expect(b.liczbaTrojkatow()).toBe(4);
    const pole = trojkaty(b.zbuduj()).reduce((s, [p, q, r]) => {
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      return (
        s +
        Math.hypot(
          (u[1] ?? 0) * (w[2] ?? 0) - (u[2] ?? 0) * (w[1] ?? 0),
          (u[2] ?? 0) * (w[0] ?? 0) - (u[0] ?? 0) * (w[2] ?? 0),
          (u[0] ?? 0) * (w[1] ?? 0) - (u[1] ?? 0) * (w[0] ?? 0),
        ) /
          2
      );
    }, 0);
    // Pole trapezu: wysokość 1 m, podstawy 2 m i 3 m wzdłuż h → 2,5 m².
    expect(pole).toBeCloseTo(2.5, 6);
  });
  it('łańcuch jednopunktowy daje wachlarz trójkątów', () => {
    const b = new BudowniczySiatki(bezZmian);
    szyj(b, 'sciany', lancuch(0, [0]), lancuch(1000, [0, 1000, 2000]), KOLOR, [0, -1, 0]);
    expect(b.liczbaTrojkatow()).toBe(2);
  });
});

describe('wielokaty2d', () => {
  it('triangulacja kwadratu z dziurą i z powtórzonym końcem', () => {
    const kontur = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ] as const;
    const dziura = [
      [3, 3],
      [7, 3],
      [7, 7],
      [3, 7],
    ] as const;
    const t = triangulacja(kontur, [dziura]);
    expect(t.punkty).toHaveLength(8);
    const pole = t.trojkaty.reduce((s, [i, j, k]) => {
      const [a, b, c] = [t.punkty[i], t.punkty[j], t.punkty[k]] as [
        [number, number],
        [number, number],
        [number, number],
      ];
      return s + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    }, 0);
    expect(pole).toBeCloseTo(100 - 16, 9);
  });
  it('przycięcie do wypukłego', () => {
    const kwadrat = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ] as const;
    const polowa = [
      [-5, -5],
      [5, -5],
      [5, 15],
      [-5, 15],
    ] as const;
    const wynik = przytnijDoWypuklego(kwadrat, polowa);
    expect(wynik.map((p) => p.map(Math.round))).toEqual(
      expect.arrayContaining([
        [0, 0],
        [5, 0],
        [5, 10],
        [0, 10],
      ]),
    );
    expect(wynik).toHaveLength(4);
    expect(
      przytnijDoWypuklego(kwadrat, [
        [20, 20],
        [30, 20],
        [30, 30],
      ]),
    ).toEqual([]);
  });
  it('przecięcia odcinka z bokami wielokątów: tylko poprzeczne i wewnątrz odcinka', () => {
    const kwadrat = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ] as const;
    expect(przeciecia([-5, 5], [15, 5], [kwadrat])).toEqual([5, 15]);
    // Odcinek wzdłuż boku (równoległy) i dotykający końcem — bez przecięć.
    expect(przeciecia([0, 0], [10, 0], [kwadrat])).toEqual([]);
    expect(przeciecia([5, 5], [20, 5], [kwadrat])).toEqual([5]);
    expect(przeciecia([20, 20], [30, 20], [kwadrat])).toEqual([]);
  });
  it('zjednoczenie liczb z tolerancją', () => {
    expect(zjednocLiczby([3, 1, 1 + 1e-9, 2, 3])).toEqual([1, 2, 3]);
  });
});
