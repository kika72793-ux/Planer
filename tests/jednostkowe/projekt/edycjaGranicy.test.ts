import { describe, expect, it } from 'vitest';
import { dlugosciBokow, katyWewnetrzne } from '@/geometria/wielokat';
import { projektDemo } from '@/projekt/demo';
import {
  operacjaDlugosciBoku,
  operacjaKataWierzcholka,
  operacjaUsunWierzcholek,
  operacjaWstawWierzcholek,
} from '@/projekt/edycjaGranicy';
import { cofnij, nowaHistoria, wykonaj, type StanHistorii } from '@/projekt/historia';
import type { Operacja, Projekt } from '@/projekt/schemat';
import type { Wynik } from '@/wspolne/wynik';

const CZAS = new Date('2026-10-28T10:00:00Z');

function zastosuj(stan: StanHistorii, op: Wynik<Operacja>): StanHistorii {
  if (!op.ok) throw new Error(op.blad);
  const w = wykonaj(stan, op.wartosc, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc;
}

const demo = () => nowaHistoria(projektDemo());
const dzialka = (s: StanHistorii) => s.projekt.site;

describe('długość boku', () => {
  it('kryterium E1-06: bok 20,80 → 21,00 m daje dokładnie 21000 mm; cofnij przywraca 20800', () => {
    const start = demo();
    const po = zastosuj(start, operacjaDlugosciBoku(dzialka(start), 0, 21_000));
    expect(dzialka(po).boundary[1]).toEqual([21_000, 0]);
    expect(dlugosciBokow(dzialka(po).boundary)[0]).toBe(21_000);
    expect(JSON.stringify(po.projekt)).toContain('21000');
    const cofniete = cofnij(po);
    expect(dzialka(cofniete).boundary[1]).toEqual([20_800, 0]);
    expect(cofniete.projekt).toEqual(start.projekt);
  });

  it('bok ukośny: wierzchołek przesunięty wzdłuż boku, długość z dokładnością do 1 mm', () => {
    const p: Projekt = projektDemo();
    p.site.boundary = [
      [0, 0],
      [30_000, 40_000],
      [0, 40_000],
    ];
    const s = zastosuj(nowaHistoria(p), operacjaDlugosciBoku(p.site, 0, 10_000));
    expect(dzialka(s).boundary[1]).toEqual([6000, 8000]);
    const nieRowny = zastosuj(nowaHistoria(p), operacjaDlugosciBoku(p.site, 0, 12_345));
    expect(Math.abs((dlugosciBokow(dzialka(nieRowny).boundary)[0] ?? 0) - 12_345)).toBeLessThan(1);
  });

  it('ostatni bok przesuwa pierwszy wierzchołek', () => {
    const s = demo();
    const op = operacjaDlugosciBoku(dzialka(s), 3, 50_000);
    expect(op.ok && op.wartosc).toEqual({ type: 'setVertex', index: 0, point: [0, -1900] });
  });

  it('błędne dane', () => {
    expect(operacjaDlugosciBoku(dzialka(demo()), 9, 1000).ok).toBe(false);
    expect(operacjaDlugosciBoku(dzialka(demo()), 0, 0).ok).toBe(false);
  });
});

describe('kąt w wierzchołku', () => {
  it.each([
    ['przeciwnie do zegara', projektDemo().site.boundary],
    ['zgodnie z zegarem', [...projektDemo().site.boundary].reverse()],
  ])('ustawia kąt wewnętrzny, zachowując długość boku (%s)', (_, granica) => {
    const p = projektDemo();
    p.site.boundary = granica;
    p.site.road = { edge: 0 };
    const s = zastosuj(nowaHistoria(p), operacjaKataWierzcholka(p.site, 0, 8500));
    const katy = katyWewnetrzne(dzialka(s).boundary);
    expect(katy[0]).toBeCloseTo(85, 1);
    const dlugosci = dlugosciBokow(dzialka(s).boundary);
    expect(Math.abs((dlugosci[0] ?? 0) - (dlugosciBokow(granica)[0] ?? 0))).toBeLessThan(1);
  });

  it('błędne dane', () => {
    expect(operacjaKataWierzcholka(dzialka(demo()), 9, 9000).ok).toBe(false);
    expect(operacjaKataWierzcholka(dzialka(demo()), 0, 0).ok).toBe(false);
    expect(operacjaKataWierzcholka(dzialka(demo()), 0, 36_000).ok).toBe(false);
  });

  it('kąt dający samoprzecięcie — operacja odrzucona, projekt bez zmian', () => {
    const s = demo();
    // 10° w wierzchołku 1: bok 48,10 m obraca się nad działką i przecina granicę zachodnią.
    const op = operacjaKataWierzcholka(dzialka(s), 1, 1000);
    if (!op.ok) throw new Error(op.blad);
    const w = wykonaj(s, op.wartosc, CZAS);
    expect(!w.ok && w.blad.komunikaty.join()).toMatch(/przecina się/);
  });
});

describe('wstawianie i usuwanie wierzchołków', () => {
  it('wstawienie w środku boku dzieli bok; droga zostaje na pierwszej części', () => {
    const s = zastosuj(demo(), operacjaWstawWierzcholek(dzialka(demo()), 0));
    expect(dzialka(s).boundary).toEqual([
      [0, 0],
      [10_400, 0],
      [20_800, 0],
      [20_800, 48_100],
      [0, 48_100],
    ]);
    expect(dzialka(s).road).toEqual({ edge: 0 });
    // 5. recenzja (D8): środek boku przy ujemnych współrzędnych — bez ujemnego zera.
    const zUjemnymi = operacjaWstawWierzcholek(
      {
        ...dzialka(demo()),
        boundary: [
          [-1, -10],
          [0, -10],
          [0, 10],
          [-1, 10],
        ],
      },
      0,
    );
    if (!zUjemnymi.ok || zUjemnymi.wartosc.type !== 'insertVertex') throw new Error('brak');
    expect(Object.is(zUjemnymi.wartosc.point[0], 0)).toBe(true);
  });

  it('wstawienie przed bokiem drogi przesuwa jej numer', () => {
    const p = projektDemo();
    p.site.road = { edge: 2 };
    const s = zastosuj(nowaHistoria(p), operacjaWstawWierzcholek(p.site, 0));
    expect(dzialka(s).road).toEqual({ edge: 3 });
    const z = zastosuj(nowaHistoria(p), operacjaWstawWierzcholek(p.site, 3));
    expect(dzialka(z).boundary).toHaveLength(5);
    expect(dzialka(z).road).toEqual({ edge: 2 });
  });

  it('usunięcie wierzchołka scala boki; droga przechodzi na scalony bok', () => {
    const z5 = zastosuj(demo(), operacjaWstawWierzcholek(dzialka(demo()), 1));
    // Pięciokąt: boki 0 (droga), 1, 2 (po podziale), 3, 4.
    for (const [usuwany, drogaPrzed, drogaPo] of [
      [2, 1, 1],
      [2, 2, 1],
      [2, 3, 2],
      [0, 0, 3],
      [0, 4, 3],
      [0, 2, 1],
      [4, 4, 3],
    ] as const) {
      const p = structuredClone(z5.projekt);
      p.site.road = { edge: drogaPrzed };
      const s = zastosuj(nowaHistoria(p), operacjaUsunWierzcholek(p.site, usuwany));
      expect(dzialka(s).boundary).toHaveLength(4);
      expect(dzialka(s).road, `usunięty ${usuwany}, droga ${drogaPrzed}`).toEqual({
        edge: drogaPo,
      });
    }
  });

  it('granica zostaje z co najmniej 3 wierzchołkami', () => {
    const p = projektDemo();
    p.site.boundary = [
      [0, 0],
      [10_000, 0],
      [0, 10_000],
    ];
    expect(operacjaUsunWierzcholek(p.site, 0).ok).toBe(false);
    const w = wykonaj(nowaHistoria(p), { type: 'removeVertex', index: 0 }, CZAS);
    expect(!w.ok && w.blad.komunikaty[0]).toMatch(/co najmniej 3/);
    expect(operacjaUsunWierzcholek(dzialka(demo()), 9).ok).toBe(false);
    expect(operacjaWstawWierzcholek(dzialka(demo()), 9).ok).toBe(false);
  });

  it('operacje z indeksem spoza granicy są odrzucane', () => {
    for (const op of [
      { type: 'insertVertex', index: 9, point: [0, 0] },
      { type: 'removeVertex', index: 9 },
    ]) {
      const w = wykonaj(demo(), op, CZAS);
      expect(!w.ok && w.blad.kod).toBe('brak-wierzcholka');
    }
  });
});
