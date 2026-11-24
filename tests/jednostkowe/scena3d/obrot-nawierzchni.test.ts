import { describe, expect, it } from 'vitest';
import { obiektDomyslny } from '@/projekt/domyslne';
import { siatkaObiektu } from '@/scena3d/modele';
import { trojkaty } from './pomocnicze-modele';

describe('nawierzchnia — obrót', () => {
  it('rot = 9000 (90°): narożnik (w, 0) względem pos przechodzi na (0, w)', () => {
    const o = obiektDomyslny('terrace', 't', [3000, 2000]);
    if (o.type !== 'terrace') throw new Error('typ');
    const taras = { ...o, size: [4000, 2000] as [number, number], rot: 9000 };
    const s = siatkaObiektu(taras, [0, 0]);
    // Rzut na scenę: (x, h, −y) w metrach; wracamy do mm działki (x, y).
    const rzut = trojkaty(s)
      .flat()
      .map(([x, , z]) => [Math.round(x * 1000), Math.round(-z * 1000)]);
    // Narożnik (pos + (w, 0)) = (7000, 2000) obraca się wokół pos do (3000, 6000).
    expect(rzut).toContainEqual([3000, 6000]);
    // Narożnik (0, d) obraca się na (−d, 0): (3000, 4000) → (1000, 2000).
    expect(rzut).toContainEqual([1000, 2000]);
    expect(rzut).toContainEqual([3000, 2000]);
    expect(rzut).not.toContainEqual([7000, 2000]);
  });
});
