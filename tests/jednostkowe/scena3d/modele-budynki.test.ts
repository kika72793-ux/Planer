import { describe, expect, it } from 'vitest';
import { obwiednia, pole } from '@/geometria/wielokat';
import type { Punkt } from '@/geometria/odcinki';
import { obrysOkapu, wysokoscCalkowita, zakresWysokosciDachu } from '@/projekt/dach';
import { DOMYSLNY_OTWOR } from '@/projekt/otwory';
import { rzutObiektu, type Budynek } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import {
  DOMYSLNE_WYMIARY_OTWORU,
  GRUBOSC_SCIANY,
  gruboscScian,
  liniaWewnetrzna,
  trapezyScian,
} from '@/scena3d/budynki';
import { siatkaObiektu } from '@/scena3d/modele';
import { liczbaTrojkatow, obwiedniaSiatki } from '@/scena3d/siatka';
import { punktNaScene } from '@/scena3d/uklad';
import {
  BEZ_OKIEN,
  dom,
  krawedzieOtwarte,
  objetosc,
  obiekt,
  promienOdleglosc,
  trojkaty,
} from './pomocnicze-modele';

const SRODEK: Punkt = [10400, 24050];

const siatka = (o: ReturnType<typeof dom>, srodek: Punkt = SRODEK) => {
  const s = siatkaObiektu(o, srodek);
  if (!s) throw new Error('brak siatki');
  return s;
};

/** Oczekiwany prostopadłościan z danych 2D: rzut = obwiednia wielokąta, pion [min(0, okap), góra]. */
function oczekiwany(rzut: readonly Punkt[], dol: number, gora: number, srodek: Punkt = SRODEK) {
  const { min, max } = obwiednia(rzut);
  const a = punktNaScene(min, srodek, dol);
  const b = punktNaScene(max, srodek, gora);
  return { min: [a[0], a[1], b[2]], max: [b[0], b[1], a[2]] };
}

function zgodna(a: { min: number[]; max: number[] }, b: { min: number[]; max: number[] }) {
  for (const k of ['min', 'max'] as const)
    for (let i = 0; i < 3; i++) expect(a[k][i]).toBeCloseTo(b[k][i] as number, 4);
}

const OKNO = (id: string, at: number, nad: Record<string, unknown> = {}) => ({
  id,
  kind: 'window',
  at,
  width: 1200,
  height: 1500,
  sill: 900,
  ...nad,
});
const DRZWI = (id: string, at: number, nad: Record<string, unknown> = {}) => ({
  id,
  kind: 'door',
  at,
  width: 1000,
  height: 2100,
  sill: 0,
  ...nad,
});

const L_OBRYS = [
  [0, 0],
  [10000, 0],
  [10000, 5000],
  [6000, 5000],
  [6000, 9000],
  [0, 9000],
];

describe('wymiary 3D = wymiary 2D (ADR-022)', () => {
  const przypadki: [string, ReturnType<typeof dom>][] = [
    ['dom dwuspadowy (demo)', dom()],
    [
      'dom dwuspadowy z kalenicą y, obrót 30°',
      dom({
        rot: 3000,
        roof: { ...BEZ_OKIEN('gable', { ridge: 'y', pitch: 2500, overhang: 700 }) },
      }),
    ],
    [
      'dom czterospadowy',
      dom({ size: [12000, 8000], roof: BEZ_OKIEN('hip', { pitch: 3000, overhang: 400 }) }),
    ],
    [
      'dom namiotowy, obrót 90°',
      dom({ rot: 9000, roof: BEZ_OKIEN('hip', { pitch: 4500, overhang: 300 }) }),
    ],
    [
      'garaż z dachem płaskim',
      obiekt({
        id: 'g',
        type: 'garage',
        pos: [1000, 2000],
        rot: 0,
        size: [3000, 6000],
        height: 2500,
        roof: BEZ_OKIEN('flat', { overhang: 200 }),
        walls: [],
      }),
    ],
    [
      'budynek gospodarczy, jednospadowy',
      obiekt({
        id: 'b',
        type: 'outbuilding',
        pos: [0, 0],
        rot: 1800,
        size: [3000, 4000],
        height: 2500,
        roof: BEZ_OKIEN('shed', { fall: 2, pitch: 1000, overhang: 200 }),
        walls: [],
      }),
    ],
    [
      'dom „L” jednospadowy',
      dom({
        size: [10000, 9000],
        outline: L_OBRYS,
        roof: BEZ_OKIEN('shed', { fall: 0, pitch: 1500, overhang: 300 }),
      }),
    ],
    [
      'dom „L” płaski, obrót 30°',
      dom({
        rot: 3000,
        size: [10000, 9000],
        outline: L_OBRYS,
        roof: BEZ_OKIEN('flat', { overhang: 300 }),
      }),
    ],
    [
      'wiata',
      obiekt({
        id: 'w',
        type: 'carport',
        pos: [3000, 3000],
        rot: 0,
        size: [3000, 5000],
        height: 2500,
        roof: BEZ_OKIEN('flat', { overhang: 200 }),
        parking: true,
      }),
    ],
    [
      'altana czterospadowa, obrót 30°',
      obiekt({
        id: 'a',
        type: 'gazebo',
        pos: [3000, 3000],
        rot: 3000,
        size: [3000, 3000],
        height: 2500,
        roof: BEZ_OKIEN('hip', { pitch: 3000, overhang: 200 }),
      }),
    ],
  ];
  it.each(przypadki)(
    '%s: prostopadłościan = obrys okapu × [min(0, okap), wysokość całkowita]',
    (_, o) => {
      const typowany = o as Budynek;
      const { okap } = zakresWysokosciDachu(typowany);
      zgodna(
        obwiedniaSiatki(siatka(o)),
        oczekiwany(obrysOkapu(typowany), Math.min(0, okap), wysokoscCalkowita(typowany)),
      );
    },
  );

  it('demo: okap 2650, kalenica 6501, całkowita 6701 mm', () => {
    const o = dom() as Budynek;
    const { okap, kalenica } = zakresWysokosciDachu(o);
    expect(okap).toBeCloseTo(3000 - 500 * Math.tan((35 * Math.PI) / 180), 6);
    expect(wysokoscCalkowita(o)).toBeCloseTo(kalenica + 200, 9);
    expect(obwiedniaSiatki(siatka(dom())).max[1]).toBeCloseTo(6.701038, 5);
  });

  it('okap poniżej terenu — rysujemy to, co w danych (pion zaczyna się poniżej 0)', () => {
    const o = dom({ roof: BEZ_OKIEN('shed', { fall: 0, pitch: 8000, overhang: 4000 }) });
    const { okap } = zakresWysokosciDachu(o as Budynek);
    expect(okap).toBeLessThan(0);
    expect(obwiedniaSiatki(siatka(o)).min[1]).toBeCloseTo(okap / 1000, 4);
  });

  it.each(przypadki.filter(([, o]) => 'walls' in o))(
    '%s: ściany mieszczą się w rzucie obiektu',
    (_, o) => {
      const typowany = o as Budynek;
      const b = obwiedniaSiatki(siatka(o), 'sciany');
      const rzut = rzutObiektu(typowany);
      const { min, max } = obwiednia(rzut);
      const a = punktNaScene(min, SRODEK);
      const c = punktNaScene(max, SRODEK);
      expect(b.min[0]).toBeCloseTo(a[0], 4);
      expect(b.max[0]).toBeCloseTo(c[0], 4);
      expect(b.max[2]).toBeCloseTo(a[2], 4);
      expect(b.min[2]).toBeCloseTo(c[2], 4);
      expect(b.min[1]).toBe(0);
      const { kalenica } = zakresWysokosciDachu(typowany);
      expect(b.max[1]).toBeLessThanOrEqual(kalenica / 1000 + 1e-5);
      if (typowany.roof.type === 'flat') expect(b.max[1]).toBeCloseTo(typowany.height / 1000, 5);
    },
  );

  it('ściany dwuspadowego dochodzą do kalenicy na szczytach', () => {
    const b = obwiedniaSiatki(siatka(dom()), 'sciany');
    expect(b.max[1] * 1000).toBeCloseTo(zakresWysokosciDachu(dom() as Budynek).kalenica, 2);
  });
});

describe('ściany: bryła zamknięta', () => {
  const okna = (bok: number, n: number, od = 1500) =>
    Array.from({ length: n }, (_, i) => OKNO(`o${bok}-${i}`, od + i * 2400));
  const przypadki: [string, ReturnType<typeof dom>][] = [
    ['bez otworów', dom()],
    [
      'dom z 10 otworami',
      dom({
        walls: [
          { side: 0, openings: [DRZWI('d1', 0), ...okna(0, 3)] },
          { side: 1, openings: okna(1, 3, 500) },
          { side: 2, openings: [DRZWI('d2', 9000), ...okna(2, 2, 700)] },
        ],
      }),
    ],
    [
      'otwory w narożnikach wypukłych (at 0, do końca ściany)',
      dom({
        walls: [
          { side: 0, openings: [OKNO('a', 0), OKNO('b', 8800)] },
          { side: 1, openings: [DRZWI('c', 0)] },
        ],
      }),
    ],
    [
      'okno w szczycie, drzwi tuż przy kalenicy',
      dom({ walls: [{ side: 1, openings: [OKNO('a', 4400, { sill: 1500, height: 1500 })] }] }),
    ],
    [
      'otwory stykające się',
      dom({
        walls: [
          { side: 0, openings: [OKNO('a', 1000), OKNO('b', 2200, { sill: 600, height: 1000 })] },
        ],
      }),
    ],
    [
      'dom „L” jednospadowy, drzwi i okna w narożnikach (także wklęsłym)',
      dom({
        size: [10000, 9000],
        outline: L_OBRYS,
        roof: BEZ_OKIEN('shed', { fall: 0, pitch: 1500, overhang: 300 }),
        walls: [
          { side: 2, openings: [DRZWI('d', 0)] },
          { side: 3, openings: [DRZWI('d2', 3000), OKNO('o1', 0)] },
          { side: 0, openings: [OKNO('o2', 0), OKNO('o3', 6000)] },
          { side: 1, openings: [OKNO('o4', 2000)] },
          { side: 5, openings: [OKNO('o5', 4000)] },
        ],
      }),
    ],
    [
      'obrót 30°, dach czterospadowy',
      dom({
        rot: 3000,
        size: [9000, 7000],
        roof: BEZ_OKIEN('hip', { pitch: 3000, overhang: 400 }),
        walls: [
          { side: 0, openings: [OKNO('a', 0), DRZWI('b', 1500)] },
          { side: 1, openings: [OKNO('c', 2000)] },
        ],
      }),
    ],
    [
      'dach płaski',
      dom({
        roof: BEZ_OKIEN('flat'),
        walls: [{ side: 3, openings: [DRZWI('a', 2000, { height: 3000 })] }],
      }),
    ],
    ['kalenica y', dom({ roof: BEZ_OKIEN('gable', { ridge: 'y', pitch: 4500 }) })],
    [
      'garaż, brama garażowa',
      obiekt({
        id: 'g',
        type: 'garage',
        pos: [0, 0],
        rot: 0,
        size: [6000, 6000],
        height: 2500,
        roof: BEZ_OKIEN('flat', { overhang: 200 }),
        walls: [{ side: 0, openings: [DRZWI('b', 1000, { width: 4000, height: 2200 })] }],
      }),
    ],
  ];
  it.each(przypadki)('%s: każda krawędź w dokładnie dwóch trójkątach', (_, o) => {
    expect(krawedzieOtwarte(trojkaty(siatka(o), 'sciany'))).toEqual([]);
  });

  it('objętość ścian dwuspadowego domu = całka wysokości spodu dachu po pierścieniu ścian', () => {
    const t = Math.tan((35 * Math.PI) / 180);
    // h(x, y) = 3 + t · min(y, 10 − y) [m]; pierścień: [0, 10]² bez [0,4; 9,6]².
    const oczekiwana = 300 + 250 * t - 9.2 * 27.6 - 9.2 * 24.84 * t;
    expect(objetosc(trojkaty(siatka(dom()), 'sciany'))).toBeCloseTo(oczekiwana, 3);
  });

  it('obwiednia ścian nie zależy od liczby otworów (otwory nie zmieniają zewnętrznej bryły)', () => {
    const z = obwiedniaSiatki(siatka(przypadki[1]?.[1] as ReturnType<typeof dom>), 'sciany');
    const bez = obwiedniaSiatki(siatka(dom()), 'sciany');
    zgodna(z, bez);
  });
});

describe('otwory', () => {
  const o = dom({
    walls: [{ side: 2, openings: [DRZWI('d', 5000), OKNO('o', 1000)] }],
  });
  const sciany = trojkaty(siatka(o), 'sciany');
  /** Czy promień z zewnątrz w głąb budynku trafia coś w obrębie ściany (do 1,5 m od punktu startu). */
  const zablokowany = (
    tr: Parameters<typeof promienOdleglosc>[0],
    p: [number, number, number],
    d: [number, number, number],
  ) => {
    const t = promienOdleglosc(tr, p, d);
    return t !== null && t < 1.5;
  };
  // Ściana N (bok 2) biegnie od (10000, 10000) do (0, 10000); z zewnątrz patrzymy na południe… w scenie −z.
  const naScianie = (at: number, h: number, odlegloscZewn: number) =>
    punktNaScene([5400 + 10000 - at, 12000 + 10000 + odlegloscZewn], SRODEK, h);

  it('promień prostopadły przez środek otworu nie trafia w ściany, obok trafia', () => {
    for (const [at, h] of [
      [5500, 1050],
      [1600, 1650],
    ] as const) {
      const p = naScianie(at, h, 1000);
      expect(zablokowany(sciany, p, [0, 0, 1])).toBe(false);
      const obok = naScianie(at - 1500, h, 1000);
      expect(zablokowany(sciany, obok, [0, 0, 1])).toBe(true);
    }
    // Powyżej nadproża i pod parapetem okna ściana jest.
    expect(zablokowany(sciany, naScianie(1600, 2600, 1000), [0, 0, 1])).toBe(true);
    expect(zablokowany(sciany, naScianie(1600, 500, 1000), [0, 0, 1])).toBe(true);
  });

  it('okno ma szybę w połowie grubości z obu stron; drzwi są puste', () => {
    const s = siatka(o);
    const szyby = trojkaty(s, 'szyby');
    expect(szyby).toHaveLength(4);
    const z = naScianie(1600, 1650, 0)[2];
    // Szyba leży w połowie grubości ściany 400 mm: 200 mm w głąb od lica zewnętrznego.
    for (const [a, b, c] of szyby) {
      for (const w of [a, b, c]) expect(w[2]).toBeCloseTo(z + 0.2, 5);
    }
    expect(zablokowany(szyby, naScianie(5500, 1050, 1000), [0, 0, 1])).toBe(false);
    expect(zablokowany(szyby, naScianie(1600, 1650, 1000), [0, 0, 1])).toBe(true);
  });

  it('brak height i sill w pliku — wymiary domyślne, przycięte do wysokości ściany', () => {
    for (const rodzaj of ['window', 'door'] as const) {
      expect(DOMYSLNE_WYMIARY_OTWORU[rodzaj].height).toBe(DOMYSLNY_OTWOR[rodzaj].height);
      expect(DOMYSLNE_WYMIARY_OTWORU[rodzaj].sill).toBe(DOMYSLNY_OTWOR[rodzaj].sill);
    }
    const bez = dom({
      walls: [{ side: 2, openings: [{ id: 'o', kind: 'window', at: 1000, width: 1200 }] }],
    });
    const t = trojkaty(siatka(bez), 'sciany');
    expect(zablokowany(t, naScianie(1600, 1650, 1000), [0, 0, 1])).toBe(false);
    expect(zablokowany(t, naScianie(1600, 2600, 1000), [0, 0, 1])).toBe(true);
    // Okno z parapetem 2800 — domyślne 1500 przycięte do ściany (3000): 200 mm otworu.
    const wysoko = dom({
      walls: [{ side: 2, openings: [OKNO('o', 1000, { sill: 2800, height: undefined })] }],
    });
    const tw = trojkaty(siatka(wysoko), 'sciany');
    expect(zablokowany(tw, naScianie(1600, 2900, 1000), [0, 0, 1])).toBe(false);
    expect(krawedzieOtwarte(tw)).toEqual([]);
  });

  it('otwory w całości w narożniku (węższe niż ukośne cięcie) nie psują bryły', () => {
    const w = dom({
      walls: [
        { side: 0, openings: [OKNO('a', 0, { width: 300 }), OKNO('b', 9900, { width: 100 })] },
      ],
    });
    expect(krawedzieOtwarte(trojkaty(siatka(w), 'sciany'))).toEqual([]);
  });
});

describe('trapezyScian i grubość ścian', () => {
  it('grubość: garaż i budynek gospodarczy 250, dom — wallThickness z projektu', () => {
    expect(GRUBOSC_SCIANY).toEqual({ garage: 250, outbuilding: 250 });
    expect(gruboscScian(dom() as Budynek)).toBe(400);
    expect(gruboscScian(dom({ wallThickness: 300 }) as Budynek)).toBe(300);
  });

  it('wallThickness zmienia linię wewnętrzną ścian (trapezy 300 mm ≠ 400 mm)', () => {
    const pole300 = trapezyScian(dom({ wallThickness: 300 }) as Budynek) ?? [];
    const pole400 = trapezyScian(dom() as Budynek) ?? [];
    const suma = (t: typeof pole300) => t.reduce((s, x) => s + pole(x.lokalnie), 0);
    expect(suma(pole300)).toBeCloseTo(10000 * 10000 - 9400 * 9400, 3);
    expect(suma(pole400)).toBeCloseTo(10000 * 10000 - 9200 * 9200, 3);
  });

  it('trapezy dzielą pierścień ścian bez nachodzenia i szczelin (prostokąt i „L”)', () => {
    for (const o of [
      dom(),
      dom({ rot: 3000, size: [10000, 9000], outline: L_OBRYS, roof: BEZ_OKIEN('flat') }),
    ]) {
      const b = o as Budynek;
      const trapezy = trapezyScian(b);
      expect(trapezy).toHaveLength(obrysLokalny(b).length);
      const wewn = liniaWewnetrzna(obrysLokalny(b), 400) as Punkt[];
      const suma = (trapezy ?? []).reduce((s, t) => s + pole(t.lokalnie), 0);
      expect(suma).toBeCloseTo(pole(obrysLokalny(b)) - pole(wewn), 3);
      // Układ działki: ten sam obwód co lokalny (obrót nie zmienia pól).
      const naDzialce = (trapezy ?? []).reduce((s, t) => s + pole(t.naDzialce), 0);
      expect(naDzialce).toBeCloseTo(suma, 3);
    }
  });

  it('wąskie skrzydło (węższe niż 2 × grubość) — brak trapezów, bryła pełna bez wyjątku', () => {
    for (const roof of [
      BEZ_OKIEN('gable', { ridge: 'x', pitch: 3500, overhang: 500 }),
      BEZ_OKIEN('hip', { pitch: 3500, overhang: 500 }),
      BEZ_OKIEN('flat'),
    ]) {
      const waski = dom({
        size: [6000, 700],
        roof,
        walls: [{ side: 0, openings: [OKNO('a', 1000)] }],
      });
      expect(trapezyScian(waski as Budynek)).toBeNull();
      const s = siatka(waski);
      expect(krawedzieOtwarte(trojkaty(s, 'sciany'))).toEqual([]);
      // Otworów nie ma: bryła pełna, bez szyb.
      expect(trojkaty(s, 'szyby')).toHaveLength(0);
      zgodna(
        obwiedniaSiatki(s),
        oczekiwany(
          obrysOkapu(waski as Budynek),
          Math.min(0, zakresWysokosciDachu(waski as Budynek).okap),
          wysokoscCalkowita(waski as Budynek),
        ),
      );
    }
    const wasko = dom({
      size: [10000, 9000],
      outline: [
        [0, 0],
        [10000, 0],
        [10000, 5000],
        [800, 5000],
        [800, 9000],
        [0, 9000],
      ],
      roof: BEZ_OKIEN('flat'),
    });
    expect(trapezyScian(wasko as Budynek)).toBeNull();
    expect(krawedzieOtwarte(trojkaty(siatka(wasko), 'sciany'))).toEqual([]);
  });
});

describe('budżet trójkątów', () => {
  it('dom z 10 otworami ≤ 1500 trójkątów', () => {
    const o = dom({
      walls: [
        { side: 0, openings: [DRZWI('d1', 0), OKNO('a', 1500), OKNO('b', 3900), OKNO('c', 6300)] },
        { side: 1, openings: [OKNO('d', 500), OKNO('e', 2900), OKNO('f', 5300)] },
        { side: 2, openings: [DRZWI('d2', 9000), OKNO('g', 700), OKNO('h', 3100)] },
      ],
    });
    expect(liczbaTrojkatow(siatka(o))).toBeLessThanOrEqual(1500);
  });
});
