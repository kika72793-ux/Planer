import { describe, expect, it } from 'vitest';
import { noweIdPokoju } from '@/app/pomieszczeniaPanel';
import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';

// Recenzja etapu 13: identyfikatory pokoi dzielą przestrzeń nazw z oknami dachowymi (schemat 13).
describe('noweIdPokoju', () => {
  it('pomija identyfikator zajęty przez okno dachowe', () => {
    const p = projektDemo();
    const zOknem: Projekt = {
      ...p,
      objects: p.objects.map((o) =>
        o.type === 'house'
          ? {
              ...o,
              roof: {
                ...o.roof,
                windows: [{ id: 'pokoj-1', side: 0, at: 1000, width: 780, height: 980 }],
              },
            }
          : o,
      ),
    } as Projekt;
    expect(noweIdPokoju(p)).toBe('pokoj-1');
    expect(noweIdPokoju(zOknem)).toBe('pokoj-2');
  });
});
