import { WERSJA_SCHEMATU, type Dom, type Projekt } from './schemat';

/**
 * Projekt demo ze specyfikacji: działka 20,80 × 48,10 m (1000,48 m²), droga od południa,
 * dom 10 × 10 m na środku szerokości działki.
 */
export function projektDemo(): Projekt {
  return {
    schemaVersion: WERSJA_SCHEMATU,
    units: 'mm',
    site: {
      source: 'demo',
      boundary: [
        [0, 0],
        [20800, 0],
        [20800, 48100],
        [0, 48100],
      ],
      north: 0,
      road: { edge: 0 },
      rules: { preset: 'WT-2024', overrides: {} },
    },
    objects: [
      {
        id: 'dom-1',
        type: 'house',
        pos: [5400, 12000],
        rot: 0,
        size: [10000, 10000],
        height: 3000,
        roof: { type: 'gable', ridge: 'x', pitch: 3500, overhang: 500, windows: [] },
        walls: [
          {
            side: 'N',
            openings: [{ id: 'drzwi-1', kind: 'door', at: 4000, width: 1000, height: 2100 }],
          },
          { side: 'E', openings: [] },
        ],
      },
    ],
    history: [],
  };
}

/** Dom z projektu demo (dla testów i przykładów). */
export function domDemo(): Dom {
  const dom = projektDemo().objects[0];
  if (dom?.type !== 'house') throw new Error('Projekt demo bez domu');
  return dom;
}
