import { describe, expect, it } from 'vitest';
import { obiektDomyslny } from '@/projekt/domyslne';
import { dlugosciOdcinkow, obiektPodPunktem, rysunekObiektu, WYGLAD } from '@/widok2d/obiekty2d';
import type { Obiekt } from '@/projekt/schemat';

// E8-01: ściana działowa na rzucie — pas o grubości ściany, przerwy i łuki drzwi.

const sciana = (doors: { id: string; at: number; width: number }[] = []): Obiekt => ({
  ...obiektDomyslny('partition', 'sciana-1', [2000, 20_000]),
  doors,
});

describe('rysunek ściany działowej', () => {
  it('bez drzwi: jeden pas 4000 × 120 mm, bez linii ogrodzenia do rysowania i bez łuków', () => {
    const r = rysunekObiektu(sciana());
    expect(r.obrys).toBeNull();
    expect(r.pasy).toEqual([
      [
        [2000, 19_940],
        [6000, 19_940],
        [6000, 20_060],
        [2000, 20_060],
      ],
    ]);
    expect(r.drzwi).toEqual([]);
    expect(r.luki).toEqual([]);
    expect(r.bramy).toEqual([]);
    expect(r.etykieta).toBe('ściana działowa');
    expect(WYGLAD.partition.wypelnienie).not.toBe('fill-none');
  });

  it('drzwi 900 mm: dwa pasy z przerwą, odcinek drzwi i łuk o promieniu szerokości', () => {
    const r = rysunekObiektu(sciana([{ id: 'd', at: 1000, width: 900 }]));
    expect(r.pasy).toHaveLength(2);
    expect(r.pasy[0]?.[1]).toEqual([3000, 19_940]);
    expect(r.pasy[1]?.[0]).toEqual([3900, 19_940]);
    expect(r.drzwi).toEqual([{ od: [3000, 20_000], do: [3900, 20_000] }]);
    expect(r.luki).toEqual([
      { srodek: [3000, 20_000], od: [3900, 20_000], do: [3000, 20_900], promien: 900 },
    ]);
  });

  it('zaznaczanie: trafienie w pas (pół grubości od osi), nie obok', () => {
    const o = [sciana()];
    expect(obiektPodPunktem(o, [4000, 20_055], 1)).toBe('sciana-1');
    expect(obiektPodPunktem(o, [4000, 20_200], 1)).toBeNull();
  });

  it('wymiary: długości kolejnych odcinków łamanej', () => {
    const d = dlugosciOdcinkow([
      [2000, 20_000],
      [6000, 20_000],
      [6000, 23_000],
    ]);
    expect(d).toEqual([
      { srodek: [4000, 20_000], dlugosc: 4000, kierunek: [1, 0] },
      { srodek: [6000, 21_500], dlugosc: 3000, kierunek: [0, 1] },
    ]);
  });
});

describe('kierunek otwierania drzwi (E13-03a)', () => {
  const z = (door: object): Obiekt =>
    ({
      ...obiektDomyslny('partition', 'sciana-1', [2000, 20_000]),
      doors: [{ id: 'd', at: 1000, width: 800, ...door }],
    }) as Obiekt;
  // Ściana od (2000, 20000) w prawo; drzwi 3000…3800 mm na osi x.

  it('bez hinge: jak dotąd — zawias na początku, skrzydło w lewo (y rośnie)', () => {
    const l = rysunekObiektu(z({})).luki[0];
    expect(l).toEqual({
      srodek: [3000, 20_000],
      od: [3800, 20_000],
      do: [3000, 20_800],
      promien: 800,
    });
  });
  it('start + left równa się domyślnemu łukowi, ale jawnie', () => {
    const l = rysunekObiektu(z({ hinge: 'start', swing: 'left' })).luki[0];
    expect(l?.srodek).toEqual([3000, 20_000]);
    expect(l?.do).toEqual([3000, 20_800]);
    expect(l?.sweep).toBeUndefined();
  });
  it('start + right: skrzydło w prawo (y maleje), przeciwny kierunek łuku', () => {
    const l = rysunekObiektu(z({ hinge: 'start', swing: 'right' })).luki[0];
    expect(l?.do).toEqual([3000, 19_200]);
    expect(l?.sweep).toBe(0);
  });
  it('end + left: zawias na końcu przerwy, skrzydło w lewo od osi', () => {
    const l = rysunekObiektu(z({ hinge: 'end', swing: 'left' })).luki[0];
    expect(l?.srodek).toEqual([3800, 20_000]);
    expect(l?.od).toEqual([3000, 20_000]);
    expect(l?.do).toEqual([3800, 20_800]);
    expect(l?.sweep).toBe(0);
  });
});
