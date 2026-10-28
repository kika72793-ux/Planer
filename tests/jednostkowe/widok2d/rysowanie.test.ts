import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { sukces } from '@/wspolne/wynik';
import {
  dodajWpis,
  kierunekOdcinka,
  parsujWpis,
  przyciagnij,
  punktWKierunku,
  zakonczRysowanie,
  type Wpis,
} from '@/widok2d/rysowanie';

function narysuj(wpisy: string[], kursor: Punkt | null = null): Punkt[] {
  let punkty: Punkt[] = [];
  for (const t of wpisy) {
    const wpis = parsujWpis(t);
    if (!wpis.ok) throw new Error(wpis.blad);
    const w = dodajWpis(punkty, wpis.wartosc, kursor);
    if (!w.ok) throw new Error(w.blad);
    punkty = w.wartosc;
  }
  return punkty;
}

describe('przyciąganie', () => {
  it('do 5 cm i do 1 cm, bez ujemnego zera', () => {
    expect(przyciagnij([1234.4, 5025], 50)).toEqual([1250, 5050]);
    expect(przyciagnij([1234.4, 5024.9], 10)).toEqual([1230, 5020]);
    expect(Object.is(przyciagnij([-10, 0], 50)[0], 0)).toBe(true);
  });
});

describe('parsujWpis', () => {
  it.each<[string, Wpis]>([
    ['0;0', { typ: 'punkt', punkt: [0, 0] }],
    ['12,5;3', { typ: 'punkt', punkt: [12_500, 3000] }],
    ['1250 cm; 300 cm', { typ: 'punkt', punkt: [12_500, 3000] }],
    ['15', { typ: 'bok', dlugosc: 15_000, kat: null }],
    ['15,00<90', { typ: 'bok', dlugosc: 15_000, kat: 9000 }],
    ['30<180°', { typ: 'bok', dlugosc: 30_000, kat: 18_000 }],
  ])('„%s”', (t, wpis) => {
    expect(parsujWpis(t)).toEqual(sukces(wpis));
  });

  it.each(['', 'abc', '1;2;3', '15<90<0', '0', '-5', '1;x', 'x;1', '15<abc'])(
    'odrzuca „%s”',
    (t) => {
      expect(parsujWpis(t).ok).toBe(false);
    },
  );
});

describe('rysowanie z klawiatury', () => {
  it('kryterium E1-07: prostokąt 15,00 × 30,00 m daje dokładne wartości w mm', () => {
    const punkty = narysuj(['0;0', '15<0', '30<90', '15<180']);
    const granica = zakonczRysowanie(punkty);
    expect(granica).toEqual(
      sukces([
        [0, 0],
        [15_000, 0],
        [15_000, 30_000],
        [0, 30_000],
      ]),
    );
  });

  it('bok bez kąta idzie w kierunku kursora', () => {
    expect(narysuj(['1;1', '5'], [1000, 9000])).toEqual([
      [1000, 1000],
      [1000, 6000],
    ]);
    expect(narysuj(['1;1', '2'], null)).toEqual([
      [1000, 1000],
      [3000, 1000],
    ]);
  });

  it('bok jako pierwszy wpis — błąd', () => {
    const w = dodajWpis([], { typ: 'bok', dlugosc: 1000, kat: 0 }, null);
    expect(w.ok).toBe(false);
  });

  it('kierunki: dokładnie dla wielokrotności 90°, zaokrąglone do mm dla innych', () => {
    expect(punktWKierunku([0, 0], 10_000, 27_000)).toEqual([0, -10_000]);
    expect(punktWKierunku([0, 0], 10_000, -9000)).toEqual([0, -10_000]);
    expect(punktWKierunku([0, 0], 10_000, 4500)).toEqual([7071, 7071]);
    expect(kierunekOdcinka([0, 0], [0, 5])).toBe(9000);
    expect(kierunekOdcinka([3, 3], [3, 3])).toBe(0);
  });
});

describe('zakończenie', () => {
  it('za mało narożników, samoprzecięcie, zamknięcie klikiem w punkt startowy', () => {
    expect(
      zakonczRysowanie([
        [0, 0],
        [1000, 0],
      ]).ok,
    ).toBe(false);
    const osemka: Punkt[] = [
      [0, 0],
      [10, 10],
      [10, 0],
      [0, 10],
    ];
    expect(zakonczRysowanie(osemka).ok).toBe(false);
    const zPowtorzeniem: Punkt[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0],
    ];
    expect(zakonczRysowanie(zPowtorzeniem)).toEqual(
      sukces([
        [0, 0],
        [10, 0],
        [10, 10],
      ]),
    );
  });
});
