import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny, TYPY_OBIEKTOW } from '@/projekt/domyslne';
import type { Obiekt } from '@/projekt/schemat';
import { pienDrzewa, srodekObiektu, type Budynek } from '@/projekt/obiekty';
import { obrysL } from '@/projekt/obrys';
import { scianyDomu } from '@/projekt/sciany';
import {
  obiektPodPunktem,
  punktNaLinii,
  rysunekObiektu,
  scianaPodPunktem,
  WYGLAD,
} from '@/widok2d/obiekty2d';

const dom = projektDemo().objects[0] as Obiekt;

describe('wygląd typów (kryterium E2-04: rozróżnialne)', () => {
  it('każdy typ ma własne wypełnienie i własną parę wypełnienie/obrys', () => {
    const pary = TYPY_OBIEKTOW.map((t) => `${WYGLAD[t].wypelnienie}|${WYGLAD[t].obrys}`);
    expect(new Set(pary).size).toBe(TYPY_OBIEKTOW.length);
    const wypelnienia = TYPY_OBIEKTOW.map((t) => WYGLAD[t].wypelnienie);
    expect(new Set(wypelnienia).size).toBe(TYPY_OBIEKTOW.length);
  });

  it('nawierzchnie i zadaszenia mają różne kreski obrysu (rozróżnialne bez koloru)', () => {
    const kreski = ['carport', 'gazebo', 'terrace', 'driveway', 'parking'].map(
      (t) => WYGLAD[t as keyof typeof WYGLAD].kreska,
    );
    expect(kreski.every(Boolean)).toBe(true);
    expect(new Set(kreski).size).toBe(kreski.length);
  });
});

describe('rysunekObiektu', () => {
  it('dom demo: obrys, okap 11 × 11 m przerywany, dwie połacie, drzwi na ścianie 2 (N)', () => {
    const r = rysunekObiektu(dom);
    expect(r.obrys).toHaveLength(4);
    expect(r.okap?.[0]).toEqual([4900, 11_500]);
    expect(r.polacie).toHaveLength(2);
    // Ściana 2 biegnie od narożnika wschodniego (ADR-020): od = at 5000, do = at 6000.
    expect(r.drzwi).toEqual([{ od: [10_400, 22_000], do: [9400, 22_000] }]);
    expect(r.okna).toEqual([]);
    expect(r.etykieta).toBe('dom');
    expect(r.pozycjaEtykiety).toEqual([10_400, 17_000]);
  });

  it('okno na ścianie S obróconego domu: odcinek w układzie działki, oddzielnie od drzwi', () => {
    const d = {
      ...obiektDomyslny('house', 'd', [1000, 2000]),
      rot: 9000,
      walls: [
        {
          side: 0,
          openings: [{ id: 'o', kind: 'window' as const, at: 2000, width: 1500 }],
        },
      ],
    };
    const r = rysunekObiektu(d);
    // Ściana S po obrocie o 90° biegnie od (1000, 2000) w górę (+y).
    expect(r.okna).toEqual([{ od: [1000, 4000], do: [1000, 5500] }]);
    expect(r.drzwi).toEqual([]);
  });

  it('dach płaski bez okapu: bez okapu i bez połaci (garaż domyślny)', () => {
    const r = rysunekObiektu(obiektDomyslny('garage', 'g'));
    expect(r.okap).toBeNull();
    expect(r.polacie).toEqual([]);
  });

  it('każdy typ daje rysunek: obrys albo linię, etykietę z nazwą typu', () => {
    for (const t of TYPY_OBIEKTOW) {
      const r = rysunekObiektu(obiektDomyslny(t, 'o', [1000, 2000]));
      expect(r.typ).toBe(t);
      expect(r.obrys !== null || r.linia !== null).toBe(true);
      expect(r.etykieta.length).toBeGreaterThan(0);
    }
  });

  it('studnia i szambo mają symbol w środku; zbiornik ≠ oczyszczalnia', () => {
    expect(rysunekObiektu(obiektDomyslny('well', 's', [0, 0])).symbol).toEqual({
      rodzaj: 'studnia',
      srodek: [500, 500],
    });
    const szambo = obiektDomyslny('septic', 's', [0, 0]);
    expect(rysunekObiektu(szambo).symbol?.rodzaj).toBe('szambo');
    expect(rysunekObiektu({ ...szambo, kind: 'treatment' }).symbol?.rodzaj).toBe('oczyszczalnia');
  });

  describe('zieleń (E3-03, ADR-023)', () => {
    const drzewo = (kind: 'deciduous' | 'conifer', rot = 0) => ({
      ...(obiektDomyslny('tree', 'd', [1000, 2000]) as Extract<Obiekt, { type: 'tree' }>),
      kind,
      rot,
    });

    it('drzewo liściaste: korona (koło) i pień w środku korony, bez promieni', () => {
      const o = drzewo('deciduous');
      const r = rysunekObiektu(o);
      expect(r.obrys).toHaveLength(64);
      expect(r.pien).toEqual({ srodek: [3000, 4000], srednica: 400 });
      expect(r.pien).toEqual(pienDrzewa(o));
      expect(r.promienie).toEqual([]);
      expect(r.symbol).toBeNull();
      expect(r.etykieta).toBe('drzewo');
      expect(r.pozycjaEtykiety).toEqual([3000, 4000]);
    });

    it('drzewo iglaste: pień i promienie wewnątrz korony', () => {
      const r = rysunekObiektu(drzewo('conifer'));
      expect(r.pien?.srodek).toEqual([3000, 4000]);
      expect(r.promienie).toHaveLength(8);
      for (const p of r.promienie) {
        const d0 = Math.hypot(p.od[0] - 3000, p.od[1] - 4000);
        const d1 = Math.hypot(p.do[0] - 3000, p.do[1] - 4000);
        expect(d0).toBeCloseTo(600, 6);
        expect(d1).toBeCloseTo(1700, 6);
      }
    });

    it('krzew: korona bez pnia i promieni, etykieta „krzew”', () => {
      const r = rysunekObiektu(obiektDomyslny('shrub', 'k', [0, 0]));
      expect(r.obrys).toHaveLength(64);
      expect(r.pien).toBeNull();
      expect(r.promienie).toEqual([]);
      expect(r.etykieta).toBe('krzew');
      expect(r.pozycjaEtykiety).toEqual([750, 750]);
    });

    it.each([0, 4500, 9000, 31_500])(
      'obrót %d: pień pozostaje w środku korony, promienie te same względem środka',
      (rot) => {
        const o = drzewo('conifer', rot);
        const r = rysunekObiektu(o);
        const srodek = srodekObiektu(o);
        expect(r.pien?.srodek).toEqual(srodek);
        expect(r.pien?.srednica).toBe(400);
        const a = rysunekObiektu(drzewo('conifer', 0));
        const as = srodekObiektu(drzewo('conifer', 0));
        r.promienie.forEach((p, i) => {
          expect(p.do[0] - srodek[0]).toBeCloseTo((a.promienie[i]?.do[0] ?? NaN) - as[0], 6);
          expect(p.do[1] - srodek[1]).toBeCloseTo((a.promienie[i]?.do[1] ?? NaN) - as[1], 6);
        });
      },
    );

    it('wygląd drzewa i krzewu różni się od siebie i od pozostałych typów', () => {
      expect(WYGLAD.tree.wypelnienie).not.toBe(WYGLAD.shrub.wypelnienie);
      expect(WYGLAD.shrub.kreska).toBeDefined();
    });

    it('trafienie w koronę (nie w róg kwadratu); drzewo na wierzchu zaznaczone', () => {
      const o = drzewo('deciduous');
      const k = obiektDomyslny('shrub', 'k', [10_000, 10_000]);
      expect(obiektPodPunktem([o, k], [1700, 3000], 0)).toBe('d'); // w koronie, poza pniem
      expect(obiektPodPunktem([o, k], [3000, 4000], 0)).toBe('d'); // w pniu
      expect(obiektPodPunktem([o, k], [1050, 2050], 0)).toBeNull(); // róg kwadratu
      expect(obiektPodPunktem([o, k], [10_750, 10_750], 0)).toBe('k');
    });
  });

  it('ogrodzenie: linia i bramy wzdłuż niej (także za załamaniem)', () => {
    const p = {
      ...obiektDomyslny('fence', 'p'),
      points: [
        [0, 0],
        [5000, 0],
        [5000, 5000],
      ] as [number, number][],
      gates: [
        { id: 'b', kind: 'gate' as const, at: 1000, width: 3000 },
        { id: 'f', kind: 'wicket' as const, at: 6000, width: 1000 },
      ],
    };
    const r = rysunekObiektu(p);
    expect(r.obrys).toBeNull();
    expect(r.linia).toHaveLength(3);
    expect(r.bramy).toEqual([
      { od: [1000, 0], do: [4000, 0] },
      { od: [5000, 1000], do: [5000, 2000] },
    ]);
  });
});

describe('punktNaLinii', () => {
  const l: [number, number][] = [
    [0, 0],
    [3000, 4000],
    [3000, 0],
  ];
  it.each([
    [0, [0, 0]],
    [2500, [1500, 2000]],
    [5000, [3000, 4000]],
    [7000, [3000, 2000]],
    [9000, [3000, 0]],
    [9999, [3000, 0]],
  ] as const)('t = %d → %j', (t, p) => {
    const [x, y] = punktNaLinii(l, t);
    expect(x).toBeCloseTo(p[0], 9);
    expect(y).toBeCloseTo(p[1], 9);
  });
});

describe('obiektPodPunktem (zaznaczanie kliknięciem)', () => {
  const garaz = obiektDomyslny('garage', 'g', [5400, 12_000]); // nachodzi na dom
  const plot = obiektDomyslny('fence', 'p', [0, 30_000]);
  const studnia = obiektDomyslny('well', 's', [0, 40_000]);
  const obiekty: Obiekt[] = [dom, garaz, plot, studnia];

  it('wnętrze obrysu; przy nachodzeniu — obiekt na wierzchu (ostatni na liście)', () => {
    expect(obiektPodPunktem(obiekty, [10_000, 20_000], 0)).toBe('dom-1');
    expect(obiektPodPunktem(obiekty, [6000, 13_000], 0)).toBe('g');
  });

  it('ogrodzenie — w tolerancji od linii; obok — nic', () => {
    expect(obiektPodPunktem(obiekty, [5000, 30_040], 50)).toBe('p');
    expect(obiektPodPunktem(obiekty, [5000, 30_080], 50)).toBeNull();
  });

  it('studnia: wewnątrz koła tak, w rogu kwadratu poza tolerancją nie', () => {
    expect(obiektPodPunktem(obiekty, [500, 40_500], 0)).toBe('s');
    expect(obiektPodPunktem(obiekty, [20, 40_020], 0)).toBeNull();
  });

  it('obrócony obiekt: punkt z obróconego obrysu', () => {
    const obrocony = { ...obiektDomyslny('parking', 'm', [0, 0]), rot: 9000 };
    // Po obrocie o 90° prostokąt 2,5 × 5 m leży w x ∈ [−5000, 0], y ∈ [0, 2500].
    expect(obiektPodPunktem([obrocony], [-4000, 1000], 0)).toBe('m');
    expect(obiektPodPunktem([obrocony], [1000, 4000], 0)).toBeNull();
  });
});

// Recenzja E2-08 (uwaga 7): trafienie w ścianę budynku, także obróconego.
describe('scianaPodPunktem', () => {
  it('dom bez obrotu: ściana 0 (S), t od początku ściany', () => {
    expect(scianaPodPunktem(dom as Budynek, [7400, 11_995], 10)).toEqual({ bok: 0, t: 2000 });
    // Ściana 2 (N) biegnie od (15 400, 22 000) na zachód.
    expect(scianaPodPunktem(dom as Budynek, [7400, 22_005], 10)).toEqual({ bok: 2, t: 8000 });
    expect(scianaPodPunktem(dom as Budynek, [10_000, 17_000], 10)).toBeNull();
  });

  it.each([3000, 9000, 18_000, 27_000])(
    'obrót %d: punkt na ścianie E, 2,5 m od jej początku',
    (rot) => {
      const b = { ...obiektDomyslny('garage', 'g', [1000, 2000]), rot };
      const e = scianyDomu(b).find((s) => s.bok === 1);
      if (!e) throw new Error('brak ściany E');
      const u = [(e.do[0] - e.od[0]) / e.dlugosc, (e.do[1] - e.od[1]) / e.dlugosc];
      // 2500 mm wzdłuż ściany, 3 mm na zewnątrz (wzdłuż normalnej).
      const p: [number, number] = [
        e.od[0] + (u[0] ?? 0) * 2500 + e.normalna[0] * 3,
        e.od[1] + (u[1] ?? 0) * 2500 + e.normalna[1] * 3,
      ];
      const w = scianaPodPunktem(b, p, 10);
      expect(w?.bok).toBe(1);
      expect(w?.t).toBeCloseTo(2500, 6);
    },
  );
});

describe('budynek „L” na rzucie (E2-11)', () => {
  const domL = {
    ...obiektDomyslny('house', 'dom-1', [0, 0]),
    size: [12_000, 10_000] as [number, number],
    outline: obrysL(12_000, 10_000, 5000, 4000),
    roof: { type: 'flat' as const, pitch: 0, overhang: 500, windows: [] },
    walls: [
      {
        side: 3,
        openings: [{ id: 'okno-1', kind: 'window' as const, at: 1000, width: 1200 }],
      },
    ],
  };

  it('obrys i okap mają 6 wierzchołków, okno na ścianie wewnętrznej 3', () => {
    const r = rysunekObiektu(domL);
    expect(r.obrys).toEqual(obrysL(12_000, 10_000, 5000, 4000));
    expect(r.okap).toHaveLength(6);
    expect(r.okap?.[3]).toEqual([7500, 6500]);
    expect(r.okna).toEqual([{ od: [7000, 7000], do: [7000, 8200] }]);
    // Wycięcie nie należy do budynku.
    expect(obiektPodPunktem([domL], [10_000, 8000], 0)).toBeNull();
    expect(obiektPodPunktem([domL], [5000, 8000], 0)).toBe('dom-1');
  });

  it('scianaPodPunktem: ściana wewnętrzna 3 (x = 7000) i 4 (y = 10 000)', () => {
    expect(scianaPodPunktem(domL, [7004, 8000], 10)).toEqual({ bok: 3, t: 2000 });
    expect(scianaPodPunktem(domL, [3000, 10_002], 10)).toEqual({ bok: 4, t: 4000 });
    expect(scianaPodPunktem(domL, [10_000, 8000], 10)).toBeNull();
  });
});
