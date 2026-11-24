import { describe, expect, it } from 'vitest';
import type { Obiekt } from '@/projekt/schemat';
import { elementyOgrodzenia } from '@/scena3d/ogrodzenia';
import { siatkaObiektu } from '@/scena3d/modele';
import { obiekt } from './pomocnicze-modele';

/** Ogrodzenie z bramami `[kind, at, width]`; schemat odrzuca niepoprawne układy. */
const ogrodzenie = (punkty: [number, number][], bramy: [string, number, number][] = []) =>
  obiekt({
    id: 'o-1',
    type: 'fence',
    points: punkty,
    height: 1500,
    gates: bramy.map(([kind, at, width], i) => ({ id: `b-${i}`, kind, at, width })),
  }) as never;

const elementy = (punkty: [number, number][], bramy: [string, number, number][] = []) =>
  elementyOgrodzenia(ogrodzenie(punkty, bramy));

const KWADRAT: [number, number][] = [
  [0, 0],
  [4000, 0],
  [4000, 4000],
  [0, 4000],
  [0, 0],
];

describe('ogrodzenia: gałęzie brzegowe', () => {
  it('brama kończąca się w załamaniu: słupek bramy 120 mm zachowuje dwusieczną wierzchołka', () => {
    const e = elementy(
      [
        [0, 0],
        [5000, 0],
        [5000, 5000],
      ],
      [['gate', 2000, 3000]],
    );
    const rog = e.slupki.find((s) => s.srodek[0] === 5000 && s.srodek[1] === 0);
    expect(rog?.bok).toBe(120);
    expect(rog?.brama).toBe(true);
    expect(rog?.styczna[0]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(e.skrzydla).toHaveLength(1);
  });

  it('koniec bramy tuż przed załamaniem (< 0,5 mm na ukosie): jeden słupek z dwusieczną wierzchołka', () => {
    // Pierwszy odcinek ma długość 1414,2136 mm; brama kończy się na 1414 mm.
    const e = elementy(
      [
        [0, 0],
        [1000, 1000],
        [2000, 0],
      ],
      [['gate', 1000, 414]],
    );
    const rog = e.slupki.filter((s) => Math.hypot(s.srodek[0] - 1000, s.srodek[1] - 1000) < 1);
    expect(rog).toHaveLength(1);
    expect(rog[0]?.bok).toBe(120);
    expect(rog[0]?.brama).toBe(true);
    // Dwusieczna kierunków (1, 1) i (1, −1) to (1, 0), a nie kierunek odcinka bramy.
    expect(rog[0]?.styczna[0]).toBeCloseTo(1, 9);
  });

  it('brama zaczynająca się w załamaniu drugiego odcinka', () => {
    const e = elementy(
      [
        [0, 0],
        [5000, 0],
        [5000, 5000],
      ],
      [['wicket', 5000, 1500]],
    );
    const rog = e.slupki.find((s) => s.srodek[0] === 5000 && s.srodek[1] === 0);
    expect(rog?.bok).toBe(120);
    expect(rog?.styczna[1]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(e.skrzydla[0]?.rodzaj).toBe('wicket');
  });

  it('linia zamknięta z bramą od punktu startu i z bramą do punktu końcowego', () => {
    const e = elementy(KWADRAT, [
      ['gate', 0, 2000],
      ['gate', 13000, 3000],
    ]);
    const start = e.slupki.filter((s) => s.srodek[0] === 0 && s.srodek[1] === 0);
    expect(start).toHaveLength(1);
    expect(start[0]?.bok).toBe(120);
    expect(start[0]?.brama).toBe(true);
    // Dwusieczna z wierzchołka (nie z kierunku bramy): ±45°.
    expect(Math.abs(start[0]?.styczna[0] ?? 0)).toBeCloseTo(Math.SQRT1_2, 9);
    expect(e.skrzydla).toHaveLength(2);
  });

  it('brama w środku odcinka linii zamkniętej: słupki bramy w kierunku odcinka', () => {
    const e = elementy(KWADRAT, [['gate', 1000, 1500]]);
    const bramowe = e.slupki.filter((s) => s.brama);
    expect(bramowe.map((s) => s.srodek)).toEqual([
      [1000, 0],
      [2500, 0],
    ]);
    for (const s of bramowe) expect(s.styczna).toEqual([1, 0]);
  });

  it('linia otwarta z jednym odcinkiem i brama obejmująca cały odcinek', () => {
    const e = elementy(
      [
        [0, 0],
        [3000, 0],
      ],
      [['gate', 0, 3000]],
    );
    expect(e.slupki.map((s) => [s.srodek, s.bok])).toEqual([
      [[0, 0], 120],
      [[3000, 0], 120],
    ]);
    expect(e.przesla).toEqual([]);
    expect(e.skrzydla).toHaveLength(1);
  });

  it('linia otwarta, której koniec leży w punkcie startu innego odcinka, nie jest zamknięta (2 punkty)', () => {
    const e = elementy([
      [0, 0],
      [2000, 0],
    ]);
    expect(e.slupki).toHaveLength(2);
    expect(e.przesla).toHaveLength(1);
  });

  it('zawrócenie linii w miejscu: słupek ma kierunek drugiego odcinka', () => {
    const e = elementy([
      [0, 0],
      [5000, 0],
      [1000, 0],
    ]);
    const zawr = e.slupki.find((s) => s.srodek[0] === 5000);
    expect(zawr?.styczna).toEqual([-1, 0]);
  });

  it('brama poza końcem linii (dane spoza schematu) jest przycięta do linii, bez wyjątku', () => {
    const o = {
      ...(ogrodzenie([
        [0, 0],
        [3000, 0],
      ]) as object),
      gates: [{ id: 'b-0', kind: 'gate', at: 9000, width: 2000 }],
    };
    const e = elementyOgrodzenia(o as never);
    expect(e.slupki.every((k) => Number.isFinite(k.srodek[0]))).toBe(true);
    expect(e.slupki.at(-1)?.srodek).toEqual([3000, 0]);
  });

  it('siatka ogrodzenia z bramą w załamaniu nie ma NaN', () => {
    const o = ogrodzenie(
      [
        [0, 0],
        [5000, 0],
        [5000, 5000],
      ],
      [['gate', 2000, 3000]],
    ) as Obiekt;
    const s = siatkaObiektu(o, [0, 0]);
    expect(s?.pozycje.every(Number.isFinite)).toBe(true);
  });
});

describe('modele: dane niepoprawne wobec typu', () => {
  it('typ spoza schematu — błąd programisty (gałąź never), nie cicha pusta siatka', () => {
    const obcy = { id: 'x', type: 'basen', pos: [0, 0], rot: 0, size: [1000, 1000] };
    expect(() => siatkaObiektu(obcy as unknown as Obiekt, [0, 0])).toThrow(/Brak modelu 3D/);
  });
});
