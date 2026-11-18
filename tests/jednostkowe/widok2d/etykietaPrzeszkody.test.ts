import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Wielokat } from '@/geometria/wielokat';
import type { Projekt } from '@/projekt/schemat';
import {
  miejsceEtykiety,
  miejsceEtykietyPozaPrzeszkodami,
  odlegloscOdPrzeszkod,
} from '@/widok2d/etykieta';
import { pokojeWidoku } from '@/widok2d/pokojeWidoku';
import { schodyWidoku } from '@/widok2d/schodyWidoku';
import { wczytajTekst } from '@/zapis/plik';

// E23-09a (UX p. 18): etykieta pomieszczenia nie leży na schodach.

const pokoj: Wielokat = [
  [0, 0],
  [6000, 0],
  [6000, 4000],
  [0, 4000],
];

describe('miejsce etykiety z omijaniem przeszkód', () => {
  it('bez przeszkód i przy odległej przeszkodzie — jak miejsceEtykiety', () => {
    expect(miejsceEtykietyPozaPrzeszkodami(pokoj, [])).toEqual(miejsceEtykiety(pokoj));
    const daleko: Wielokat = [
      [10_000, 0],
      [11_000, 0],
      [11_000, 1000],
      [10_000, 1000],
    ];
    expect(miejsceEtykietyPozaPrzeszkodami(pokoj, [daleko])).toEqual(miejsceEtykiety(pokoj));
  });
  it('schody w środku pokoju: koło etykiety leży w pokoju, poza schodami', () => {
    const schody: Wielokat = [
      [2000, 0],
      [4000, 0],
      [4000, 4000],
      [2000, 4000],
    ];
    const m = miejsceEtykietyPozaPrzeszkodami(pokoj, [schody]);
    expect(miejsceEtykiety(pokoj).punkt[0]).toBe(3000); // bez przeszkód: dokładnie na schodach
    expect(m.promien).toBeGreaterThan(900);
    expect(odlegloscOdPrzeszkod(m.punkt, [schody])).toBeGreaterThanOrEqual(m.promien - 1e-6);
    expect(m.punkt[0] - m.promien).toBeGreaterThanOrEqual(-1e-6);
    expect(m.punkt[0] + m.promien).toBeLessThanOrEqual(6000 + 1e-6);
  });
  it('pokój w całości pod schodami: promień 0', () => {
    expect(miejsceEtykietyPozaPrzeszkodami(pokoj, [pokoj]).promien).toBe(0);
  });
});

describe('rzut 2D: pomieszczenia domu piętrowego ze schodami', () => {
  it('żadna etykieta (koło) nie dotyka schodów ani otworu schodów', () => {
    const w = wczytajTekst(
      readFileSync(
        new URL('../../wzorcowe/dom-pietrowy-pokoje-schody.planer.json', import.meta.url),
        'utf8',
      ),
    );
    if (!w.ok) throw new Error('wzorzec');
    const projekt: Projekt = w.wartosc.projekt;
    const schody = schodyWidoku(projekt, 'dom-1-parter');
    const przeszkody = schody.flatMap((s) => [s.obrys, ...s.stopnie.map((x) => x.wielokat)]);
    expect(przeszkody.length).toBeGreaterThan(10);
    const pokoje = pokojeWidoku(projekt, 'dom-1-parter');
    expect(pokoje.length).toBe(4);
    for (const k of pokoje) {
      if (k.srednica === 0) continue;
      // Dokładność wyszukiwania biegunów: 5 mm.
      expect(odlegloscOdPrzeszkod(k.srodek, przeszkody), k.nazwa).toBeGreaterThanOrEqual(
        k.srednica / 2 - 6,
      );
    }
  });
});
