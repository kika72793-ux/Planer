import { describe, expect, it } from 'vitest';
import { obiektDomyslny } from '@/projekt/domyslne';
import { rzutObiektu, type ObiektTypu } from '@/projekt/obiekty';
import { siatkaZBloku, zbudujTeren } from '@/scena3d/terenNmt';
import { obiekt } from './pomocnicze-modele';

const ORIGIN: [number, number] = [500_000_000, 400_000_000];
const SITE = {
  boundary: [
    [0, 0],
    [30_000, 0],
    [30_000, 20_000],
    [0, 20_000],
  ] as [number, number][],
  origin2180: ORIGIN,
};

function siatka(wyspa: ((x: number, y: number) => boolean) | null) {
  const [kolumny, wiersze] = [71, 61];
  const h: (number | null)[] = [];
  for (let j = 0; j < wiersze; j++)
    for (let i = 0; i < kolumny; i++) {
      const x = -20_000 + i * 1000;
      const y = -20_000 + j * 1000;
      h.push(wyspa?.(x, y) ? null : Math.round(100_000 + 0.1 * x + 0.05 * y));
    }
  const s = siatkaZBloku({
    e0Mm: ORIGIN[0] - 20_000,
    n0Mm: ORIGIN[1] - 20_000,
    krokMm: 1000,
    kolumny,
    wiersze,
    h,
  });
  if (!s) throw new Error('brak siatki');
  return s;
}

describe('posadowienie przy brakach danych NMT pod domem (E11-09)', () => {
  const dom = obiekt({
    ...obiektDomyslny('house', 'dom-1', [8_000, 6_000]),
    pos: [10_000, 5_000],
  }) as ObiektTypu<'house'>;
  const obrys = rzutObiektu(dom);
  const [x0, x1] = [Math.min(...obrys.map((p) => p[0])), Math.max(...obrys.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...obrys.map((p) => p[1])), Math.max(...obrys.map((p) => p[1]))];

  it('pełne dane: posadowienie pewne', () => {
    const t = zbudujTeren({ siatka: siatka(null), site: SITE, obiekty: [dom] });
    expect(t?.niepewne).toEqual([]);
    expect(t?.podloza.map((p) => p.id)).toEqual(['dom-1']);
  });

  it('wyspa braku pod domem na stoku: dom ma podłoże, oznaczone jako niepewne, nie niżej niż teren w narożnikach', () => {
    const s = siatka(
      (x, y) => x >= x0 - 1500 && x <= x1 + 1500 && y >= y0 - 1500 && y <= y1 + 1500,
    );
    const t = zbudujTeren({ siatka: s, site: SITE, obiekty: [dom] });
    if (!t) throw new Error('brak terenu');
    expect(t.niepewne).toEqual(['dom-1']);
    const poziom = t.podloza.find((p) => p.id === 'dom-1')?.poziomMm;
    expect(poziom).toBeDefined();
    for (const p of obrys) {
      expect(poziom ?? -Infinity).toBeGreaterThanOrEqual(t.wysokoscNmt(p) - 1);
    }
    // dostępne próbki dają maksimum co najmniej tak wysokie, jak teren w narożniku NE
    expect(t.poziomObiektu(dom)).toBe(poziom);
  });
});
