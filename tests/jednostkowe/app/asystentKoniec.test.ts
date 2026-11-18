import { describe, expect, it } from 'vitest';
import { obwiedniaDomow } from '@/app/asystentKoniec';
import { projektDemo } from '@/projekt/demo';

describe('obwiedniaDomow (E23-02b)', () => {
  it('demo: dom 10 × 10 m w obwiedni wraz z okapem', () => {
    const o = obwiedniaDomow(projektDemo());
    expect(o).not.toBeNull();
    // Dom [5400, 12000] 10 × 10 m, okap 500 mm: obrys + okap ≥ 10 m w każdą stronę, ≪ działka.
    const szer = (o?.max[0] ?? 0) - (o?.min[0] ?? 0);
    const gl = (o?.max[1] ?? 0) - (o?.min[1] ?? 0);
    expect(szer).toBeGreaterThanOrEqual(10000);
    expect(szer).toBeLessThanOrEqual(11500);
    expect(gl).toBeGreaterThanOrEqual(10000);
    expect(gl).toBeLessThanOrEqual(11500);
  });

  it('bez domu → null (rzut zostaje dopasowany do działki)', () => {
    const p = projektDemo();
    expect(obwiedniaDomow({ ...p, objects: [] })).toBeNull();
  });
});
