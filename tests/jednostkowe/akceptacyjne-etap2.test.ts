import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import {
  odlegloscDoPokazania,
  odlegloscOdBoku,
  operacjaOdlegloscOdBoku,
} from '@/projekt/odleglosci';
import { zastosuj } from '@/projekt/operacje';
import type { Obiekt, Projekt } from '@/projekt/schemat';

/** Testy akceptacyjne 1 i 2 (docs/SPECYFIKACJA-I-ROADMAPA.md) na poziomie operacji. */
const CZAS = new Date('2026-10-29T12:00:00.000Z');
const calkowite = (p: readonly number[]) => p.every((v) => Number.isInteger(v));

function zastosujOp(p: Projekt, op: Parameters<typeof zastosuj>[1]): Projekt {
  const w = zastosuj(p, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc.projekt;
}

describe('Test akceptacyjny 1 (precyzja): dom dokładnie 4000 mm od granicy', () => {
  it('własność: losowa działka (bok ukośny) i dom (obrót w setnych) → pokazane 4000, pos całkowite', () => {
    const dom0 = projektDemo().objects[0] as Obiekt;
    let sprawdzone = 0;
    fc.assert(
      fc.property(
        fc.integer({ min: 20_000, max: 60_000 }), // szerokość działki
        fc.integer({ min: 20_000, max: 60_000 }), // wysokość działki
        fc.integer({ min: 0, max: 15_000 }), // skos prawej strony
        fc.integer({ min: 0, max: 35_999 }), // obrót w setnych stopnia
        fc.integer({ min: 0, max: 3 }), // bok
        fc.double({ min: 0.2, max: 0.8, noNaN: true }),
        fc.double({ min: 0.2, max: 0.8, noNaN: true }),
        (szer, wys, skos, rot, bok, fx, fy) => {
          const granica: [number, number][] = [
            [0, 0],
            [szer, 0],
            [szer - skos, wys],
            [0, wys],
          ];
          const pos: [number, number] = [
            Math.round(fx * (szer - skos - 10_000)),
            Math.round(fy * (wys - 10_000)),
          ];
          const dom = { ...dom0, pos, rot, size: [10_000, 10_000] } as Obiekt;
          const op = operacjaOdlegloscOdBoku(dom, granica, bok, 4000);
          if (!op.ok) return; // dom nie naprzeciw boku — powód zamiast złej wartości
          const nowy =
            op.wartosc?.type === 'move' ? ({ ...dom, pos: op.wartosc.to } as Obiekt) : dom;
          const d = odlegloscOdBoku(nowy, granica, bok)?.odleglosc ?? -1;
          sprawdzone++;
          expect(odlegloscDoPokazania(d)).toBe(4000);
          if (nowy.type !== 'fence') expect(calkowite((nowy as { pos: number[] }).pos)).toBe(true);
        },
      ),
      { numRuns: 500 },
    );
    expect(sprawdzone).toBeGreaterThan(100); // własność nie jest pusta
  });

  it('własność: ta sama operacja przez zastosuj — projekt zachowuje całkowite pos', () => {
    const p = projektDemo();
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 35_999 }), (rot) => {
        const obrocony = zastosujOp(p, { type: 'rotate', id: 'dom-1', rot });
        const dom = obrocony.objects[0] as Obiekt;
        const op = operacjaOdlegloscOdBoku(dom, obrocony.site.boundary, 0, 4000);
        if (!op.ok || !op.wartosc) return;
        const po = zastosujOp(obrocony, op.wartosc).objects[0] as Obiekt;
        expect(calkowite((po as { pos: number[] }).pos)).toBe(true);
        expect(
          odlegloscDoPokazania(odlegloscOdBoku(po, obrocony.site.boundary, 0)?.odleglosc ?? -1),
        ).toBe(4000);
      }),
      { numRuns: 200 },
    );
  });
});

describe('Test akceptacyjny 2 (precyzja): przesunięcie o 1 cm', () => {
  it('własność: 1000 kolejnych move o ±10 mm daje dokładnie oczekiwane pos i odległość', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(-10, 10), { minLength: 1000, maxLength: 1000 }),
        (kroki) => {
          let p = projektDemo();
          const dom = p.objects[0] as Obiekt;
          const start = (dom as { pos: [number, number] }).pos;
          const op0 = operacjaOdlegloscOdBoku(dom, p.site.boundary, 0, 4000);
          if (!op0.ok || !op0.wartosc) throw new Error('brak operacji 4000');
          p = zastosujOp(p, op0.wartosc);
          let y = (p.objects[0] as unknown as { pos: [number, number] }).pos[1];
          for (const k of kroki) {
            y += k;
            p = zastosujOp(p, { type: 'move', id: 'dom-1', to: [start[0], y] });
          }
          const koniec = p.objects[0] as unknown as { pos: [number, number] };
          expect(koniec.pos).toEqual([start[0], 4000 + kroki.reduce((a, b) => a + b, 0)]);
          expect(calkowite(koniec.pos)).toBe(true);
          expect(odlegloscOdBoku(p.objects[0] as Obiekt, p.site.boundary, 0)?.odleglosc).toBe(
            koniec.pos[1],
          );
        },
      ),
      { numRuns: 3 },
    );
  }, 120_000);
});
