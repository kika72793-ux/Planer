import { describe, expect, it } from 'vitest';
import { opisPlanu, planDoFormularza, punktOdczytu } from '@/app/planZMapy';

const PROSTOKAT = [
  [0, 0],
  [20_000, 0],
  [20_000, 30_000],
  [0, 30_000],
] as const;

describe('punkt odczytu planu (E11-04b)', () => {
  it('prostokąt: środek ciężkości', () => {
    expect(punktOdczytu(PROSTOKAT)).toEqual([10_000, 15_000]);
  });

  it('kształt „L” ze środkiem ciężkości w wycięciu: punkt i tak leży w działce', () => {
    const l = [
      [0, 0],
      [30_000, 0],
      [30_000, 2000],
      [2000, 2000],
      [2000, 30_000],
      [0, 30_000],
    ] as const;
    const p = punktOdczytu(l);
    expect(p).not.toBeNull();
    // wewnątrz ramienia pionowego albo poziomego
    const [x, y] = p as readonly [number, number];
    expect((x >= 0 && x <= 2000 && y >= 0 && y <= 30_000) || (y >= 0 && y <= 2000)).toBe(true);
  });

  it('zdegenerowana granica → null', () => {
    expect(punktOdczytu([])).toBeNull();
    expect(
      punktOdczytu([
        [0, 0],
        [1000, 0],
        [2000, 0],
      ]),
    ).toBeNull();
  });
});

describe('opis i formularz planu z mapy (E11-04b)', () => {
  it('„Uchwała … — teren …”, bez dublowania słowa „Uchwała”', () => {
    expect(opisPlanu({ symbol: '1MN', uchwala: { numer: 'Nr XII/34/2019' } })).toBe(
      'Uchwała Nr XII/34/2019 — teren 1MN',
    );
    expect(opisPlanu({ symbol: '2U', uchwala: { numer: 'Uchwała nr 5/2020' } })).toBe(
      'Uchwała nr 5/2020 — teren 2U',
    );
    expect(opisPlanu({ symbol: '3MW' })).toBe('Plan miejscowy — teren 3MW');
    expect(opisPlanu({ uchwala: { numer: '7' } })).toBe('Uchwała 7');
  });

  it('ucina do 200 znaków i usuwa znaki sterujące', () => {
    const t = opisPlanu({ symbol: 'A\nB', uchwala: { numer: 'x'.repeat(400) } });
    expect(t.length).toBeLessThanOrEqual(200);
    expect(opisPlanu({ symbol: 'A\u0007\nB' })).toBe('Plan miejscowy — teren A B');
  });

  it('wskaźniki i linie zostają, data tylko poprawna, stara data znika', () => {
    const stary = {
      kind: 'WZ' as const,
      reference: 'stara',
      date: '2010-01-01',
      maxCoverage: 3050,
      buildingLines: [{ edge: 0, distance: 4000 }],
    };
    const z = planDoFormularza(
      { symbol: '1MN', uchwala: { numer: 'Nr 1', data: '2019-03-28' } },
      stary,
    );
    expect(z).toEqual({
      kind: 'MPZP',
      reference: 'Uchwała Nr 1 — teren 1MN',
      date: '2019-03-28',
      maxCoverage: 3050,
      buildingLines: [{ edge: 0, distance: 4000 }],
    });
    const bez = planDoFormularza(
      { symbol: '1MN', uchwala: { numer: 'Nr 1', data: '28.03.2019' } },
      stary,
    );
    expect('date' in bez).toBe(false);
    expect(planDoFormularza({ symbol: 'X' }, undefined)).toEqual({
      kind: 'MPZP',
      reference: 'Plan miejscowy — teren X',
      buildingLines: [],
    });
  });
});
