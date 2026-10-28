import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { Obiekt } from '@/projekt/schemat';
import {
  celePrzyciagania,
  obiektPrzesuniety,
  operacjaPrzesuniecia,
  przesuniecieODlugosc,
  przyciagnijObrot,
  przyciagnijPrzesuniecie,
} from '@/widok2d/przeciaganie';

const demo = projektDemo();
const dom = demo.objects[0] as Obiekt;
const bezCeli = { punkty: [], odcinki: [] };

describe('przesunięcie po siatce', () => {
  it.each([
    [[12.3, -7], 10, [10, -10]],
    [[10, 0], 10, [10, 0]],
    [[24, 26], 50, [0, 50]],
    [[-74.9, 125], 50, [-50, 150]],
  ] as const)('surowe %j, krok %d → %j', (surowe, krok, wynik) => {
    const w = przyciagnijPrzesuniecie(dom, [...surowe], bezCeli, krok, 0);
    expect(w.przesuniecie).toEqual(wynik);
    expect(w.przyciagniecie.rodzaj).toBe('siatka');
  });

  it('własność: bez celów przesunięcie to całkowita wielokrotność kroku, najbliższa surowemu', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        fc.constantFrom(10, 50),
        (x, y, krok) => {
          const [dx, dy] = przyciagnijPrzesuniecie(dom, [x, y], bezCeli, krok, 0).przesuniecie;
          expect(Number.isInteger(dx) && Number.isInteger(dy)).toBe(true);
          expect(dx % krok === 0 && dy % krok === 0).toBe(true);
          expect(Math.abs(dx - x)).toBeLessThanOrEqual(krok / 2);
          expect(Object.is(dx, -0) || Object.is(dy, -0)).toBe(false);
        },
      ),
    );
  });
});

describe('przyciąganie do narożników i krawędzi', () => {
  const garaz = obiektDomyslny('garage', 'g', [16_000, 12_000]); // 3 × 6 m
  const obiekty: Obiekt[] = [dom, garaz];
  const cele = celePrzyciagania(obiekty, 'g', demo.site.boundary);

  it('narożnik do narożnika: lewy dolny narożnik garażu dokładnie na prawy dolny domu', () => {
    // Dom: x 5400–15 400, y 12 000–22 000. Garaż przesunięty o (−570, +3) — blisko (15 400, 12 000).
    const w = przyciagnijPrzesuniecie(garaz, [-597, 3], cele, 50, 100);
    expect(w.przyciagniecie).toEqual({ rodzaj: 'naroznik', punkt: [15_400, 12_000] });
    expect(w.przesuniecie).toEqual([-600, 0]);
  });

  it('narożnik do krawędzi: garaż dosunięty do ściany E domu (bez narożnika w pobliżu)', () => {
    const w = przyciagnijPrzesuniecie(garaz, [-620, 3000], cele, 50, 100);
    expect(w.przyciagniecie.rodzaj).toBe('krawedz');
    expect(w.przesuniecie).toEqual([-600, 3000]);
  });

  it('narożnik granicy do krawędzi obiektu', () => {
    // Garaż przesunięty tak, że jego dolna krawędź jest 40 mm nad narożnikiem działki (20 800, 0).
    const g = obiektDomyslny('garage', 'g2', [19_000, 40]);
    const c = celePrzyciagania([g], 'g2', demo.site.boundary);
    const w = przyciagnijPrzesuniecie(g, [0, 0], c, 50, 100);
    expect(w.przyciagniecie.rodzaj).toBe('krawedz');
    // Najbliżej: narożnik garażu (19 000, 40) do krawędzi granicy y = 0.
    expect(w.przesuniecie).toEqual([0, -40]);
  });

  it('narożnik ma pierwszeństwo przed bliższą krawędzią', () => {
    const w = przyciagnijPrzesuniecie(garaz, [-590, 80], cele, 50, 100);
    expect(w.przyciagniecie.rodzaj).toBe('naroznik');
  });

  it('poza tolerancją — siatka', () => {
    const w = przyciagnijPrzesuniecie(garaz, [-2000, 3000], cele, 50, 100);
    expect(w.przyciagniecie.rodzaj).toBe('siatka');
  });
});

// Recenzja E2-05 (uwagi 1–2): przy zwykłej skali tolerancja to ok. 400 mm.
describe('obiekt przy granicy: bez „lepkości”, krok siatki wzdłuż krawędzi', () => {
  const garaz = obiektDomyslny('garage', 'g', [10_000, 0]); // dolna krawędź na granicy y = 0
  const cele = celePrzyciagania([garaz], 'g', demo.site.boundary);

  it('odsunięcie od granicy o jeden krok (5 cm) — nie wraca do styku', () => {
    expect(przyciagnijPrzesuniecie(garaz, [0, 50], cele, 50, 400).przesuniecie).toEqual([0, 50]);
    expect(przyciagnijPrzesuniecie(garaz, [0, 10], cele, 10, 400).przesuniecie).toEqual([0, 10]);
    expect(przyciagnijPrzesuniecie(garaz, [0, 300], cele, 50, 400).przesuniecie).toEqual([0, 300]);
  });

  it('przesuwanie wzdłuż granicy: składowa równoległa to wielokrotność kroku', () => {
    // 30 mm od granicy, przesunięty o (37, 5): prostopadle dosunięty do granicy, wzdłuż niej
    // 37 mm → najbliższa wielokrotność kroku, 50 mm.
    const g = obiektDomyslny('garage', 'g', [10_000, 30]);
    const c = celePrzyciagania([g], 'g', demo.site.boundary);
    const w = przyciagnijPrzesuniecie(g, [37, 5], c, 50, 400);
    expect(w.przyciagniecie.rodzaj).toBe('krawedz');
    expect(w.przesuniecie).toEqual([50, -30]);
  });

  it('przesunięcie wzdłuż granicy obiektu już na niej — po kroku siatki', () => {
    const w = przyciagnijPrzesuniecie(garaz, [137, 3], cele, 50, 400);
    expect(w.przesuniecie).toEqual([150, 0]);
  });
});

describe('obiekty okrągłe jako cele', () => {
  it('studnia daje środek i 4 punkty skrajne, nie 64 wierzchołki', () => {
    const s = obiektDomyslny('well', 's', [0, 0]);
    const c = celePrzyciagania([s], 'x', []);
    expect(c.punkty).toEqual([
      [500, 500],
      [1000, 500],
      [500, 1000],
      [0, 500],
      [500, 0],
    ]);
  });
});

describe('operacje i podgląd', () => {
  it('move dla obiektu z położeniem, setFencePath dla ogrodzenia', () => {
    expect(operacjaPrzesuniecia(dom, [10, -20])).toEqual({
      type: 'move',
      id: 'dom-1',
      to: [5410, 11_980],
    });
    const p = obiektDomyslny('fence', 'p', [0, 0]);
    expect(operacjaPrzesuniecia(p, [10, 0])).toEqual({
      type: 'setFencePath',
      id: 'p',
      points: [
        [10, 0],
        [10_010, 0],
      ],
    });
    expect(obiektPrzesuniety(p, [0, 5])).toMatchObject({
      points: [
        [0, 5],
        [10_000, 5],
      ],
    });
  });
});

describe('obrót', () => {
  const kwadrat = demo.site.boundary;
  it('do pełnych stopni, z dala od kierunku boków', () => {
    // Boki demo: 0° i 90° — 45,3° jest daleko od nich.
    expect(przyciagnijObrot(4530, [10_000, 20_000], kwadrat)).toEqual({
      rot: 4500,
      doGranicy: false,
    });
    expect(przyciagnijObrot(4570, [10_000, 20_000], kwadrat)).toEqual({
      rot: 4600,
      doGranicy: false,
    });
    expect(przyciagnijObrot(-150, [10_000, 20_000], kwadrat).rot).toBe(0);
  });

  it('do kierunku najbliższego boku granicy (równolegle i prostopadle), także ukośnego', () => {
    // Działka obrócona o 30°: boki pod 30° i 120°.
    const kat = Math.PI / 6;
    const obroc = ([x, y]: [number, number]): [number, number] => [
      Math.round(x * Math.cos(kat) - y * Math.sin(kat)),
      Math.round(x * Math.sin(kat) + y * Math.cos(kat)),
    ];
    const ukosna = (
      [
        [0, 0],
        [20_000, 0],
        [20_000, 30_000],
        [0, 30_000],
      ] as [number, number][]
    ).map(obroc);
    const srodek = obroc([10_000, 1000]); // blisko boku pod 30°
    const w = przyciagnijObrot(3150, srodek, ukosna);
    expect(w.doGranicy).toBe(true);
    expect(Math.abs(w.rot - 3000)).toBeLessThanOrEqual(1);
    const prost = przyciagnijObrot(11_850, srodek, ukosna);
    expect(prost.doGranicy).toBe(true);
    expect(Math.abs(prost.rot - 12_000)).toBeLessThanOrEqual(1);
    expect(przyciagnijObrot(3500, srodek, ukosna).doGranicy).toBe(false);
  });

  it('wynik zawsze całkowity w [0, 36 000)', () => {
    fc.assert(
      fc.property(fc.double({ min: -1e5, max: 1e5, noNaN: true }), (k) => {
        const { rot } = przyciagnijObrot(k, [10_000, 20_000], kwadrat);
        expect(Number.isInteger(rot) && rot >= 0 && rot < 36_000).toBe(true);
      }),
    );
  });
});

describe('wpis długości w trakcie przeciągania (E2-06)', () => {
  it.each([
    [[300, 4], 1500, [1500, 0]],
    [[-2, 300], 1500, [0, 1500]],
    [[-300, -20], 1000, [-1000, 0]],
    [[3, -300], 250, [0, -250]],
    [[300, 300], 1000, [707, 707]],
  ] as const)('ruch %j, długość %d → %j', (surowe, dl, wynik) => {
    expect(przesuniecieODlugosc([...surowe], dl)).toEqual(wynik);
  });

  it('bez ruchu kierunek nieznany — null', () => {
    expect(przesuniecieODlugosc([0, 0], 1000)).toBeNull();
  });
});
