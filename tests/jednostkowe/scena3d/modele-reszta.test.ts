import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { obwiednia } from '@/geometria/wielokat';
import {
  GRUBOSC_DACHU,
  wysokoscDachu,
  wysokoscPolaci,
  polacieDachu,
  type ObiektZDachemIWysokoscia,
} from '@/projekt/dach';
import { obiektDomyslny } from '@/projekt/domyslne';
import { rzutObiektu } from '@/projekt/obiekty';
import {
  elementyOgrodzenia,
  MAKS_ROZSTAW_SLUPKOW,
  PRZEKROJ_SLUPKA,
  PRZEKROJ_SLUPKA_BRAMY,
} from '@/scena3d/ogrodzenia';
import { maModel, siatkaObiektu } from '@/scena3d/modele';
import { liczbaTrojkatow, obwiedniaSiatki } from '@/scena3d/siatka';
import { punktNaScene } from '@/scena3d/uklad';
import { slupyZadaszenia } from '@/scena3d/zadaszenia';
import type { Obiekt } from '@/projekt/schemat';
import {
  BEZ_OKIEN,
  dom,
  obiekt,
  poleTrojkatow,
  promienOdleglosc,
  trojkaty,
} from './pomocnicze-modele';

const SRODEK: Punkt = [0, 0];
const siatka = (o: Obiekt, srodek: Punkt = SRODEK) => {
  const s = siatkaObiektu(o, srodek);
  if (!s) throw new Error('brak siatki');
  return s;
};

const ogrodzenie = (points: [number, number][], gates: unknown[] = [], height = 1500) =>
  obiekt({ id: 'og-1', type: 'fence', height, points, gates });
const wiata = (nad: Record<string, unknown> = {}) =>
  obiekt({
    id: 'w-1',
    type: 'carport',
    pos: [3000, 3000],
    rot: 0,
    size: [3000, 5000],
    height: 2500,
    roof: BEZ_OKIEN('flat', { overhang: 200 }),
    parking: true,
    ...nad,
  });
const altana = (nad: Record<string, unknown> = {}) =>
  obiekt({
    id: 'a-1',
    type: 'gazebo',
    pos: [1000, 1000],
    rot: 0,
    size: [3000, 3000],
    height: 2500,
    roof: BEZ_OKIEN('hip', { pitch: 3000, overhang: 200 }),
    ...nad,
  });

describe('okna dachowe (wycięcie w pokryciu)', () => {
  const okno = { id: 'okno-d', pos: [4000, 4000], size: [1000, 1000] };
  const zOknem = dom({
    roof: { type: 'gable', ridge: 'x', pitch: 3500, overhang: 500, windows: [okno] },
  });
  const centrum = (o: Obiekt, x: number, y: number, h: number) => {
    const pos = (o as { pos: Punkt }).pos;
    return punktNaScene([pos[0] + x, pos[1] + y], SRODEK, h);
  };

  it('okno przy kalenicy nie zmienia obwiedni', () => {
    const a = obwiedniaSiatki(siatka(zOknem));
    const b = obwiedniaSiatki(siatka(dom()));
    expect(a).toEqual(b);
  });

  it('promień pionowy w środku okna trafia szybę 50 mm pod wierzchem pokrycia', () => {
    const o = zOknem as ObiektZDachemIWysokoscia;
    const polac = polacieDachu(o)[0];
    if (!polac) throw new Error('brak połaci');
    const wierzch = wysokoscPolaci(o, polac, [4500, 4500]) + 200;
    const s = siatka(zOknem);
    const start = centrum(zOknem, 4500, 4500, 20000);
    const doSzyby = promienOdleglosc(trojkaty(s, 'okna-dachowe'), start, [0, -1, 0]);
    expect(doSzyby).toBeCloseTo(20 - (wierzch - 50) / 1000, 4);
    // Cała siatka: pierwsze trafienie to szyba (wycięcie), nie pokrycie.
    expect(promienOdleglosc(trojkaty(s), start, [0, -1, 0])).toBeCloseTo(doSzyby ?? NaN, 6);
    // Obok okna pierwsze trafienie to wierzch pokrycia.
    const obok = centrum(zOknem, 2000, 2000, 20000);
    const wierzchObok = wysokoscPolaci(o, polac, [2000, 2000]) + 200;
    expect(promienOdleglosc(trojkaty(s), obok, [0, -1, 0])).toBeCloseTo(20 - wierzchObok / 1000, 4);
  });

  it('okno węższe niż dwie ramy (100 mm) — pomijane w całości (ADR-022)', () => {
    const waskie = dom({
      roof: {
        type: 'gable',
        ridge: 'x',
        pitch: 3500,
        overhang: 500,
        windows: [{ id: 'w', pos: [4000, 4000], size: [90, 800] }],
      },
    });
    const s = siatka(waskie);
    expect(trojkaty(s, 'okna-dachowe')).toHaveLength(0);
    expect(liczbaTrojkatow(s)).toBe(liczbaTrojkatow(siatka(dom())));
  });

  it('świetlik na dachu płaskim: szyba 50 mm pod wierzchem (3150 mm)', () => {
    const plaski = dom({
      roof: BEZ_OKIEN('flat', { windows: [{ id: 's', pos: [2000, 2000], size: [1000, 1000] }] }),
    });
    const s = siatka(plaski);
    const szyba = trojkaty(s, 'okna-dachowe').filter(([a, b, c]) =>
      [a, b, c].every((w) => w[1] === a[1]),
    );
    expect(szyba.length).toBeGreaterThan(0);
    expect(szyba[0]?.[0][1]).toBeCloseTo(3.15, 5);
    expect(obwiedniaSiatki(s).max[1]).toBeCloseTo(3.2, 5);
  });

  it('dwa okna na dwóch połaciach', () => {
    const dwa = dom({
      roof: {
        type: 'gable',
        ridge: 'x',
        pitch: 3500,
        overhang: 500,
        windows: [
          { id: 'a', pos: [1000, 1000], size: [1000, 1000] },
          { id: 'b', pos: [6000, 7000], size: [1500, 1000] },
        ],
      },
    });
    expect(trojkaty(siatka(dwa), 'okna-dachowe')).toHaveLength(2 * 10);
  });
});

describe('zadaszenia', () => {
  it('wiata 3 × 5 m ma 6 słupów, altana 3 × 3 m — 4', () => {
    expect(slupyZadaszenia(wiata() as never)).toHaveLength(6);
    expect(slupyZadaszenia(altana() as never)).toHaveLength(4);
  });

  it('rozstaw osi słupów ≤ 3000 mm i przekroje 120 / 100 mm', () => {
    const duza = wiata({ size: [9000, 3000] });
    const slupy = slupyZadaszenia(duza as never);
    expect(slupy.length).toBe(4 + 2 + 2);
    expect(new Set(slupy.map((s) => s.przekroj))).toEqual(new Set([120]));
    expect(new Set(slupyZadaszenia(altana() as never).map((s) => s.przekroj))).toEqual(
      new Set([100]),
    );
    const doleX = slupy
      .filter((s) => s.srodek[1] === 60)
      .map((s) => s.srodek[0])
      .sort((a, b) => a - b);
    for (let i = 1; i < doleX.length; i++)
      expect((doleX[i] ?? 0) - (doleX[i - 1] ?? 0)).toBeLessThanOrEqual(3000);
  });

  it('słupy sięgają spodu dachu; przy jednospadowym mają różne wysokości', () => {
    const o = wiata({ roof: BEZ_OKIEN('shed', { fall: 0, pitch: 2000, overhang: 200 }) });
    const slupy = slupyZadaszenia(o as never);
    for (const s of slupy) {
      const [x, y] = s.srodek;
      expect(s.wysokosc).toBeGreaterThanOrEqual(wysokoscDachu(o as never, [x, y]) - 1e-6);
    }
    expect(new Set(slupy.map((s) => Math.round(s.wysokosc))).size).toBeGreaterThan(1);
    // Najwyższy słup sięga górnej krawędzi dachu na obrysie (5 m od ściany spadku).
    expect(Math.max(...slupy.map((s) => s.wysokosc))).toBeCloseTo(
      2500 + 5000 * Math.tan((20 * Math.PI) / 180),
      6,
    );
  });

  it.each([
    ['wiata', wiata()],
    ['altana obrócona o 30°', altana({ rot: 3000 })],
    [
      'wiata obrócona o 90°, dach jednospadowy',
      wiata({ rot: 9000, roof: BEZ_OKIEN('shed', { fall: 2, pitch: 1500, overhang: 0 }) }),
    ],
  ] as const)('%s: słupy zajmują dokładnie rzut obiektu', (_, o) => {
    const s = siatka(o);
    const b = obwiedniaSiatki(s, 'slupy');
    const { min, max } = obwiednia(rzutObiektu(o as never));
    const a = punktNaScene(min, SRODEK);
    const c = punktNaScene(max, SRODEK);
    expect(b.min[0]).toBeCloseTo(a[0], 4);
    expect(b.max[0]).toBeCloseTo(c[0], 4);
    expect(b.max[2]).toBeCloseTo(a[2], 4);
    expect(b.min[2]).toBeCloseTo(c[2], 4);
    expect(b.min[1]).toBe(0);
  });
});

describe('słupy a spód dachu (bez szczeliny, bez wystawania)', () => {
  const nadSlupem = (o: unknown, s: { srodek: Punkt; przekroj: number }): number[] => {
    const pol = s.przekroj / 2;
    const wyniki: number[] = [];
    for (let i = 0; i <= 20; i++)
      for (let j = 0; j <= 20; j++)
        wyniki.push(
          wysokoscDachu(o as never, [
            s.srodek[0] - pol + (s.przekroj * i) / 20,
            s.srodek[1] - pol + (s.przekroj * j) / 20,
          ]),
        );
    return wyniki;
  };

  it('wiata dwuspadowa 3 × 5 m, kalenica nad słupem pośrednim: wierzch = kalenica', () => {
    const o = wiata({ roof: BEZ_OKIEN('gable', { ridge: 'x', pitch: 3500, overhang: 0 }) });
    const posrednie = slupyZadaszenia(o as never).filter((s) => s.srodek[1] === 2500);
    expect(posrednie).toHaveLength(2);
    for (const s of posrednie) {
      expect(s.wysokosc).toBeCloseTo(2500 + 2500 * Math.tan((35 * Math.PI) / 180), 6);
      expect(s.wysokosc).toBeGreaterThanOrEqual(Math.max(...nadSlupem(o, s)) - 1e-6);
    }
  });

  it('własność: słup nie wystaje ponad pokrycie, a przy różnicy ≤ grubości nie ma szczeliny', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('flat', 'shed', 'gable', 'hip'),
        fc.constantFrom('x', 'y'),
        fc.integer({ min: 0, max: 8999 }),
        fc.constantFrom('carport', 'gazebo'),
        (rodzaj, kalenica, pitch, typ) => {
          const dodatki =
            rodzaj === 'flat'
              ? {}
              : rodzaj === 'shed'
                ? { fall: 0, pitch }
                : rodzaj === 'gable'
                  ? { ridge: kalenica, pitch }
                  : { pitch };
          const roof = BEZ_OKIEN(rodzaj, { ...dodatki, overhang: 200 });
          const o = typ === 'carport' ? wiata({ roof }) : altana({ roof });
          for (const s of slupyZadaszenia(o as never)) {
            const h = nadSlupem(o, s);
            expect(s.wysokosc).toBeLessThanOrEqual(Math.min(...h) + GRUBOSC_DACHU + 1e-6);
            if (Math.max(...h) - Math.min(...h) <= GRUBOSC_DACHU)
              expect(s.wysokosc).toBeGreaterThanOrEqual(Math.max(...h) - 1e-6);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('ogrodzenie', () => {
  it('słupki co ≤ 2500 mm; bez bram — przęsło między każdą parą słupków', () => {
    const o = ogrodzenie([
      [0, 0],
      [20000, 0],
    ]);
    const e = elementyOgrodzenia(o as never);
    expect(e.slupki).toHaveLength(9);
    expect(e.przesla).toHaveLength(8);
    expect(e.skrzydla).toEqual([]);
    const x = e.slupki.map((s) => s.srodek[0]).sort((a, b) => a - b);
    for (let i = 1; i < x.length; i++)
      expect((x[i] ?? 0) - (x[i - 1] ?? 0)).toBeLessThanOrEqual(MAKS_ROZSTAW_SLUPKOW);
    expect(new Set(e.slupki.map((s) => s.bok))).toEqual(new Set([PRZEKROJ_SLUPKA]));
  });

  it('brama: słupki 120 na krawędziach, brak przęsła w przerwie, zamknięte skrzydło ze szczeliną', () => {
    const o = ogrodzenie(
      [
        [0, 0],
        [12000, 0],
      ],
      [{ id: 'b', kind: 'gate', at: 4000, width: 3000 }],
    );
    const e = elementyOgrodzenia(o as never);
    const bramowe = e.slupki.filter((s) => s.brama).map((s) => s.srodek[0]);
    expect(bramowe.sort((a, b) => a - b)).toEqual([4000, 7000]);
    expect(e.slupki.filter((s) => s.brama).every((s) => s.bok === PRZEKROJ_SLUPKA_BRAMY)).toBe(
      true,
    );
    for (const p of e.przesla) {
      const [a, b] = [p.od[0], p.do[0]].sort((x, y) => x - y);
      expect((a ?? 0) >= 7000 - 1e-6 || (b ?? 0) <= 4000 + 1e-6).toBe(true);
    }
    expect(e.skrzydla).toEqual([{ od: [4080, 0], do: [6920, 0], rodzaj: 'gate' }]);
    // Skrzydło ma własną część siatki.
    expect(siatka(o).czesci.map((c) => c.nazwa)).toEqual(['slupy', 'przesla', 'bramy']);
  });

  it('brama na początku i na końcu linii; wąska brama bez skrzydła', () => {
    const o = ogrodzenie(
      [
        [0, 0],
        [6000, 0],
      ],
      [
        { id: 'a', kind: 'gate', at: 0, width: 2000 },
        { id: 'b', kind: 'wicket', at: 5900, width: 100 },
      ],
    );
    const e = elementyOgrodzenia(o as never);
    expect(e.slupki.filter((s) => s.srodek[0] === 0)).toHaveLength(1);
    expect(e.slupki.filter((s) => s.srodek[0] === 6000)).toHaveLength(1);
    expect(e.skrzydla).toHaveLength(1);
    expect(e.skrzydla[0]?.rodzaj).toBe('gate');
  });

  it('załamanie: słupek wzdłuż dwusiecznej; zawrócenie linii nie psuje kierunku', () => {
    const o = ogrodzenie([
      [0, 0],
      [5000, 0],
      [5000, 5000],
    ]);
    const e = elementyOgrodzenia(o as never);
    const rog = e.slupki.find((s) => s.srodek[0] === 5000 && s.srodek[1] === 0);
    expect(rog?.styczna[0]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(rog?.styczna[1]).toBeCloseTo(Math.SQRT1_2, 9);
    const zawroc = elementyOgrodzenia(
      ogrodzenie([
        [0, 0],
        [5000, 0],
        [0, 0],
      ]) as never,
    );
    for (const s of zawroc.slupki) expect(Number.isFinite(s.styczna[0])).toBe(true);
  });

  it('linia zamknięta: jeden słupek w punkcie startu, dwusieczna z obu odcinków', () => {
    const o = ogrodzenie([
      [0, 0],
      [4000, 0],
      [4000, 4000],
      [0, 4000],
      [0, 0],
    ]);
    const e = elementyOgrodzenia(o as never);
    expect(e.slupki.filter((s) => s.srodek[0] === 0 && s.srodek[1] === 0)).toHaveLength(1);
    const start = e.slupki.find((s) => s.srodek[0] === 0 && s.srodek[1] === 0);
    expect(Math.abs(start?.styczna[0] ?? 0)).toBeCloseTo(Math.SQRT1_2, 9);
    expect(Math.abs(start?.styczna[1] ?? 0)).toBeCloseTo(Math.SQRT1_2, 9);
    // 4 narożniki + po jednym słupku pośrednim na bokach 4000 mm (rozstaw 2000).
    expect(e.slupki).toHaveLength(8);
  });

  it('pion [0, wysokość], rzut punktów + co najwyżej połowa przekątnej słupka bramy (85 mm)', () => {
    const punkty: [number, number][] = [
      [1000, 2000],
      [26000, 2000],
      [26000, 42000],
    ];
    const o = ogrodzenie(punkty, [
      { id: 'b', kind: 'gate', at: 8000, width: 4000 },
      { id: 'f', kind: 'wicket', at: 30000, width: 1000 },
    ]);
    const s = siatka(o, [500, 700]);
    const b = obwiedniaSiatki(s);
    expect(b.min[1]).toBe(0);
    expect(b.max[1]).toBeCloseTo(1.5, 6);
    const { min, max } = obwiednia(punkty);
    const a = punktNaScene(min, [500, 700]);
    const c = punktNaScene(max, [500, 700]);
    const tol = 0.085;
    expect(b.min[0]).toBeGreaterThanOrEqual(a[0] - tol);
    expect(b.min[0]).toBeLessThanOrEqual(a[0] + 1e-6);
    expect(b.max[0]).toBeLessThanOrEqual(c[0] + tol);
    expect(b.max[0]).toBeGreaterThanOrEqual(c[0] - 1e-6);
    expect(b.max[2]).toBeLessThanOrEqual(a[2] + tol);
    expect(b.min[2]).toBeGreaterThanOrEqual(c[2] - tol);
  });

  it('budżet: 100 m ogrodzenia ≤ 2000 trójkątów', () => {
    const o = ogrodzenie([
      [0, 0],
      [100000, 0],
    ]);
    expect(liczbaTrojkatow(siatka(o))).toBeLessThanOrEqual(2000);
  });

  it('wysokość mniejsza niż 200 mm: przęsło od połowy wysokości', () => {
    const o = ogrodzenie(
      [
        [0, 0],
        [3000, 0],
      ],
      [],
      100,
    );
    expect(obwiedniaSiatki(siatka(o), 'przesla').min[1]).toBeCloseTo(0.05, 6);
  });
});

describe('siatkaObiektu', () => {
  it('taras, podjazd, miejsce postojowe, szambo i studnia zostają bryłami zastępczymi', () => {
    for (const typ of ['terrace', 'driveway', 'parking', 'septic', 'well'] as const) {
      const o = obiektDomyslny(typ, 'x', [0, 0]);
      expect(maModel(o)).toBe(false);
      expect(siatkaObiektu(o, SRODEK)).toBeNull();
    }
    for (const typ of ['house', 'garage', 'outbuilding', 'carport', 'gazebo', 'fence'] as const) {
      expect(maModel(obiektDomyslny(typ, 'x', [0, 0]))).toBe(true);
    }
  });

  it('obiekty domyślne: bez NaN, trójkątów zerowych; tyle kolorów co wierzchołków', () => {
    for (const typ of ['house', 'garage', 'outbuilding', 'carport', 'gazebo', 'fence'] as const) {
      const s = siatka(obiektDomyslny(typ, 'x', [3000, 2000]));
      expect(s.pozycje.length).toBe(s.kolory.length);
      expect(s.pozycje.length % 9).toBe(0);
      expect([...s.pozycje, ...s.kolory].every(Number.isFinite)).toBe(true);
      for (const t of trojkaty(s)) expect(poleTrojkatow([t])).toBeGreaterThan(0);
      expect(s.czesci.reduce((n, c) => n + c.liczba, 0)).toBe(liczbaTrojkatow(s));
    }
  });

  it('nie zmienia zamrożonego obiektu; środek sceny przesuwa model', () => {
    const zamroz = <T>(x: T): T => {
      if (x && typeof x === 'object') {
        for (const v of Object.values(x)) zamroz(v);
        Object.freeze(x);
      }
      return x;
    };
    const o = zamroz(
      dom({ walls: [{ side: 0, openings: [{ id: 'a', kind: 'window', at: 1000, width: 1200 }] }] }),
    );
    const a = siatka(o, [0, 0]);
    const b = siatka(o, [1000, 2000]);
    expect(b.pozycje[0]).toBeCloseTo((a.pozycje[0] ?? 0) - 1, 5);
    expect(b.pozycje[2]).toBeCloseTo((a.pozycje[2] ?? 0) + 2, 5);
    expect(b.pozycje[1]).toBe(a.pozycje[1]);
  });
});
