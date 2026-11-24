import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import type { Dom, Projekt } from '@/projekt/schemat';
import { kreski, obszaryScian, WZORY_KRESKOWANIA } from '@/widok2d/kreskowanie';
import { wczytajTekst } from '@/zapis/plik';

// E22-10a: kreskowanie ścian wg rodzaju — geometria kresek.

const dlugosc = (k: readonly (readonly [Punkt, Punkt])[]) =>
  k.reduce(
    (s, [a, b]) =>
      s + Math.hypot((b[0] as number) - (a[0] as number), (b[1] as number) - (a[1] as number)),
    0,
  );

describe('kreski', () => {
  const kw = [
    [0, 0],
    [1000, 0],
    [1000, 1000],
    [0, 1000],
  ] as [number, number][];
  it('suma długości kresek ≈ pole / odstęp (pod 45° i 135°)', () => {
    for (const kat of [45, 135, 0, 90]) {
      const d = dlugosc(kreski([kw], kat, 50));
      expect(Math.abs(d - 1_000_000 / 50) / (1_000_000 / 50), `kąt ${kat}`).toBeLessThan(0.02);
    }
  });
  it('otwór (pierścień wewnętrzny) nie jest kreskowany', () => {
    const otwor = [
      [250, 250],
      [750, 250],
      [750, 750],
      [250, 750],
    ] as [number, number][];
    const k = kreski([kw, otwor], 0, 50);
    // Żadna kreska w pasie y ∈ (250, 750) nie wchodzi w x ∈ (250, 750).
    for (const [a, b] of k) {
      if (a[1] > 250 && a[1] < 750) {
        expect(Math.min(a[0], b[0]) >= 750 || Math.max(a[0], b[0]) <= 250).toBe(true);
      }
    }
    const bez = dlugosc(kreski([kw], 0, 50));
    // Ubyło ok. 500 mm × (500 / 50) kresek.
    expect(Math.abs(bez - dlugosc(k) - 500 * (500 / 50))).toBeLessThan(500);
  });
  it('pusty obszar lub odstęp ≤ 0 — bez kresek', () => {
    expect(kreski([], 45, 10)).toEqual([]);
    expect(kreski([kw], 45, 0)).toEqual([]);
  });
  it('wzory: nośna 45°, działowa 135° (różne)', () => {
    expect(WZORY_KRESKOWANIA.nosna.kat).not.toBe(WZORY_KRESKOWANIA.dzialowa.kat);
  });
});

describe('obszaryScian', () => {
  const w = wczytajTekst(
    readFileSync(
      new URL('../../wzorcowe/pomieszczenia-prostokat-3-pokoje.planer.json', import.meta.url),
      'utf8',
    ),
  );
  if (!w.ok) throw new Error('wzorzec');
  const projekt: Projekt = w.wartosc.projekt;
  const dom = projekt.objects.find((o) => o.type === 'house') as Dom;
  it('dom 10×8 gr. 400: pierścień ścian zewnętrznych + dwie ściany działowe', () => {
    const o = obszaryScian(projekt, dom, 'dom-1-parter');
    const nosne = o.filter((x) => x.rodzaj === 'nosna');
    expect(nosne).toHaveLength(1);
    expect(nosne[0]?.pierscienie).toHaveLength(2); // obrys i wnętrze (otwór)
    expect(o.filter((x) => x.rodzaj === 'dzialowa').length).toBeGreaterThanOrEqual(2);
  });
});
