import { WERSJA_SCHEMATU, type Projekt } from './schemat';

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
            side: 2,
            openings: [
              {
                id: 'drzwi-1',
                kind: 'door',
                at: 5000,
                width: 1000,
                height: 2100,
                floor: 'dom-1-parter',
              },
            ],
          },
          { side: 1, openings: [] },
        ],
        wallThickness: 400,
        floors: [
          {
            id: 'dom-1-parter',
            name: 'Parter',
            kind: 'ground',
            height: 3000,
            slab: 0,
            rooms: [],
            stairs: [],
            furniture: [],
          },
        ],
      },
    ],
    dimensions: [],
    history: [],
  };
}
