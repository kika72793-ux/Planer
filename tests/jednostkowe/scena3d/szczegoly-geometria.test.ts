import { describe, expect, it } from 'vitest';
import type { Budynek } from '@/projekt/obiekty';
import { geometriaZSiatki } from '@/scena3d/geometriaSceny';
import { ARCHITEKTURA_BRAK, ARCHITEKTURA_PELNA } from '@/scena3d/jakosc';
import { siatkaObiektu } from '@/scena3d/modele';
import { obwiedniaBryly, obwiedniaSiatki } from '@/scena3d/siatka';
import { obiekt } from './pomocnicze-modele';

/*
 * E9-10: geometria węzła budynku ze szczegółami. Pełna obwiednia (obcinanie, trafienia) obejmuje szczegóły,
 * a `userData.obwiednia` (hak testowy, ADR-023: obwiednia 3D = rzut 2D) i `userData.szczegoly` (liczby
 * elementów) opisują bryłę bez nich. Bez szczegółów geometria nie ma żadnego z tych pól.
 */

const dom = obiekt({
  id: 'dom-g',
  type: 'house',
  pos: [5000, 5000],
  rot: 0,
  size: [10000, 8000],
  height: 3000,
  roof: { type: 'gable', ridge: 'x', pitch: 3500, overhang: 500, windows: [] },
  walls: [
    {
      side: 0,
      openings: [{ id: 'o1', kind: 'window', at: 1000, width: 1200, height: 1500, sill: 900 }],
    },
  ],
}) as Budynek;

describe('geometriaZSiatki: szczegóły architektury', () => {
  it('ze szczegółami: userData niesie liczby i obwiednię bryły, a boundingBox obejmuje szczegóły', () => {
    const siatka = siatkaObiektu(dom, [10000, 9000], ARCHITEKTURA_PELNA);
    const g = geometriaZSiatki(siatka);
    expect(g.userData['szczegoly']).toBe(siatka.szczegoly);
    expect(g.userData['szczegoly']).toMatchObject({ okna: 1, parapety: 1, rynny: 2, kominy: 1 });
    expect(g.userData['obwiednia']).toEqual(obwiedniaBryly(siatka));
    const pelna = obwiedniaSiatki(siatka);
    const box = g.boundingBox;
    expect(box?.min.x).toBeCloseTo(pelna.min[0], 5);
    expect(box?.max.y).toBeCloseTo(pelna.max[1], 5);
    // Komin i rynna wystają ponad / poza bryłę.
    expect(pelna.max[1]).toBeGreaterThan(
      (g.userData['obwiednia'] as { max: number[] }).max[1] as number,
    );
    g.dispose();
  });

  it('bez szczegółów: żadnych pól userData, boundingBox jak dotąd', () => {
    for (const a of [undefined, ARCHITEKTURA_BRAK]) {
      const siatka = siatkaObiektu(dom, [10000, 9000], a);
      const g = geometriaZSiatki(siatka);
      expect(g.userData).toEqual({});
      expect(g.boundingBox?.max.y).toBeCloseTo(obwiedniaSiatki(siatka).max[1], 5);
      g.dispose();
    }
  });
});
