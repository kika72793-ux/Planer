import { describe, expect, it } from 'vitest';
import { obiektDomyslny } from '@/projekt/domyslne';
import { brylyZastepcze } from '@/scena3d/bryly';

describe('bryły zastępcze — obrót', () => {
  it('rot = 9000 (90°): narożnik (w, 0) względem pos przechodzi na (0, w)', () => {
    const o = obiektDomyslny('house', 'd', [3000, 2000]);
    if (o.type !== 'house') throw new Error('typ');
    const dom = {
      ...o,
      pos: [3000, 2000] as [number, number],
      size: [4000, 2000] as [number, number],
      rot: 9000,
    };
    const [b] = brylyZastepcze([dom], [0, 0]);
    const kontur = (b?.kontur ?? []).map(([x, y]) => [Math.round(x * 1000), Math.round(y * 1000)]);
    // Narożnik (pos + (w, 0)) = (7000, 2000) obraca się wokół pos do (3000, 6000).
    expect(kontur).toContainEqual([3000, 6000]);
    // Narożnik (0, d) obraca się na (−d, 0): (3000, 4000) → (1000, 2000).
    expect(kontur).toContainEqual([1000, 2000]);
    expect(kontur).toContainEqual([3000, 2000]);
  });
});
