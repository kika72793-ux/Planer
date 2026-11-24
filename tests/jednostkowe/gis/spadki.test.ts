import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { wysokoscW } from '@/gis/nmt';
import { posadowienie, roznicaWysokosci, spadek, wPoligonie, type Poligon } from '@/gis/spadki';
import { ORIGIN, przypadkiTerenu, siatkaZListy, siatkaZPrzypadku } from './pomocnicze-gis';

const przypadki = przypadkiTerenu();
function ok<T>(w: { ok: true; wartosc: T } | { ok: false; blad: unknown }): T {
  if (!w.ok) throw new Error(String(w.blad));
  return w.wartosc;
}

describe('spadki: wzorzec z teren-licz.py (Fraction/Decimal, bez kodu aplikacji)', () => {
  it.each(przypadki.map((p) => [p.nazwa, p] as const))('%s', (_n, p) => {
    const s = siatkaZPrzypadku(p);
    const site = { boundary: p.boundary, origin2180: p.origin2180, north: p.north };

    const r = roznicaWysokosci(s, site);
    if (p.roznica.blad) expect(r.ok).toBe(false);
    else {
      const { blad: _b, ...oczekiwana } = p.roznica;
      expect(ok(r)).toEqual(oczekiwana);
    }

    const sp = spadek(s, site);
    if (p.spadek.blad) expect(sp.ok).toBe(false);
    else {
      const w = ok(sp);
      expect(w.sredniSetne).toBe(p.spadek.sredniSetne);
      expect(w.najwiekszySetne).toBe(p.spadek.najwiekszySetne);
      expect(w.komorek).toBe(p.spadek.komorek);
      for (const k of [
        'kierunekSiatkiSetne',
        'kierunekGeograficznySetne',
        'kierunekNajwiekszegoSetne',
      ] as const) {
        const e = p.spadek[k];
        if (e === null) expect(w[k]).toBeNull();
        else
          expect(
            Math.min(Math.abs((w[k] as number) - e), 36_000 - Math.abs((w[k] as number) - e)),
          ).toBeLessThanOrEqual(1);
      }
    }

    const po = posadowienie(s, site, p.obrys);
    if (p.posadowienie.blad) expect(po.ok).toBe(false);
    else expect(ok(po)).toBe(p.posadowienie.mm);
  });

  it('płaszczyzna 5 % w trzech kierunkach: 500 setnych procenta, kierunki w dół stoku', () => {
    const wz = (n: string) => przypadki.find((p) => p.nazwa === n) as (typeof przypadki)[number];
    const dla = (n: string) => {
      const p = wz(n);
      return ok(
        spadek(siatkaZPrzypadku(p), {
          boundary: p.boundary,
          origin2180: p.origin2180,
          north: p.north,
        }),
      );
    };
    expect(dla('plaszczyzna-5-wschod')).toMatchObject({
      sredniSetne: 500,
      najwiekszySetne: 500,
      kierunekSiatkiSetne: 27_000,
      kierunekGeograficznySetne: 26_650,
    });
    expect(dla('plaszczyzna-5-polnoc')).toMatchObject({
      sredniSetne: 500,
      kierunekSiatkiSetne: 18_000,
      kierunekGeograficznySetne: 6000,
    });
    const ukos = dla('plaszczyzna-5-ukos');
    expect(ukos.sredniSetne).toBe(500);
    expect(Math.abs((ukos.kierunekSiatkiSetne as number) - 21_687)).toBeLessThanOrEqual(1); // 180° + atan(3/4)
  });
});

describe('spadek średni: moduł średniego gradientu (szum NMT się uśrednia)', () => {
  const dla = (n: string) => {
    const p = przypadki.find((x) => x.nazwa === n) as (typeof przypadki)[number];
    return ok(
      spadek(siatkaZPrzypadku(p), {
        boundary: p.boundary,
        origin2180: p.origin2180,
        north: p.north,
      }),
    );
  };
  it('płaszczyzna 5 % + szum ±50 mm: średni ≈ 5 % (±0,1 p.p.), największy pokazuje szum', () => {
    const w = dla('plaszczyzna-5-szum-50mm');
    expect(Math.abs(w.sredniSetne - 500)).toBeLessThanOrEqual(10);
    expect(w.najwiekszySetne).toBeGreaterThan(w.sredniSetne);
  });
  it('teren płaski + szum ±50 mm: średni ≈ 0 (nie kilka %), największy bez zmian', () => {
    const w = dla('plaszczyzna-plaska-szum-50mm');
    expect(w.sredniSetne).toBeLessThanOrEqual(10);
    expect(w.najwiekszySetne).toBeGreaterThan(100);
  });
  it('symetryczny stożek: gradienty się znoszą → średni ≈ 0, brak kierunku średniego', () => {
    const w = dla('fikstura-stozek');
    expect(w.sredniSetne).toBe(0);
    expect(w.kierunekSiatkiSetne).toBeNull();
    expect(w.najwiekszySetne).toBe(5000);
  });
});

describe('wPoligonie', () => {
  const L: Poligon = [
    [0, 0],
    [4000, 0],
    [4000, 1000],
    [1000, 1000],
    [1000, 4000],
    [0, 4000],
  ];
  it.each([
    [500, 500, true],
    [3500, 500, true],
    [500, 3500, true],
    [2000, 2000, false], // we wklęsłości litery L
    [5000, 500, false],
    [-1, 500, false],
    [0, 0, true], // wierzchołek
    [2000, 0, true], // brzeg
    [1000, 2500, true], // brzeg wewnętrzny
    [4000, 1000, true],
    [4001, 1000, false],
    [2000, 1000, true], // brzeg wklęsły
  ])('(%d, %d) → %s', (x, y, oczekiwane) => {
    expect(wPoligonie(x, y, L)).toBe(oczekiwane);
  });

  it('promień przez wierzchołek nie liczy się podwójnie', () => {
    const romb: Poligon = [
      [0, 1000],
      [1000, 0],
      [2000, 1000],
      [1000, 2000],
    ];
    expect(wPoligonie(500, 1000, romb)).toBe(true);
    expect(wPoligonie(-1, 1000, romb)).toBe(false);
    expect(wPoligonie(2001, 1000, romb)).toBe(false);
  });

  it('własność: dla prostokąta zgodna z testem obwiedni (brzeg włącznie)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -50, max: 50 }),
        fc.integer({ min: -50, max: 50 }),
        fc.integer({ min: -10, max: 10 }),
        fc.integer({ min: -10, max: 10 }),
        fc.integer({ min: 1, max: 20 }),
        fc.integer({ min: 1, max: 20 }),
        (x, y, x0, y0, w, h) => {
          const p: Poligon = [
            [x0, y0],
            [x0 + w, y0],
            [x0 + w, y0 + h],
            [x0, y0 + h],
          ];
          expect(wPoligonie(x, y, p)).toBe(x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h);
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe('spadek i różnica wysokości: własności i błędy', () => {
  const prost = (szer: number, wys: number) =>
    [
      [0, 0],
      [szer, 0],
      [szer, wys],
      [0, wys],
    ] as [number, number][];

  it('własność: płaszczyzna h = a·i + b·j → spadek = |(a, b)| / 1000, kierunek „w dół” (±1)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -150, max: 150 }),
        fc.integer({ min: -150, max: 150 }),
        fc.integer({ min: 0, max: 35_999 }),
        (a, b, north) => {
          fc.pre(a !== 0 || b !== 0);
          const kol = 12;
          const wie = 12;
          const h = Array.from(
            { length: kol * wie },
            (_, idx) => 100_000 + a * (idx % kol) + b * Math.floor(idx / kol),
          );
          const s = siatkaZListy(ORIGIN[0] - 2000, ORIGIN[1] - 2000, 1000, kol, wie, h);
          const w = ok(spadek(s, { boundary: prost(8000, 8000), origin2180: ORIGIN, north }));
          const oczekiwany = Math.round((Math.hypot(a, b) / 1000) * 10_000);
          expect(Math.abs(w.sredniSetne - oczekiwany)).toBeLessThanOrEqual(1);
          expect(Math.abs(w.najwiekszySetne - oczekiwany)).toBeLessThanOrEqual(1);
          const stopnie = (Math.atan2(-a, -b) * 18_000) / Math.PI;
          const roznica = (x: number, y: number): number =>
            Math.min(Math.abs(x - y), 36_000 - Math.abs(x - y));
          expect(
            roznica(
              w.kierunekSiatkiSetne as number,
              ((Math.round(stopnie) % 36_000) + 36_000) % 36_000,
            ),
          ).toBeLessThanOrEqual(1);
          expect(
            roznica(
              w.kierunekGeograficznySetne as number,
              (((Math.round(stopnie) - north) % 36_000) + 36_000) % 36_000,
            ),
          ).toBeLessThanOrEqual(1);
          expect(w.kierunekGeograficznySetne).toBeGreaterThanOrEqual(0);
          expect(w.kierunekGeograficznySetne).toBeLessThan(36_000);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('teren płaski: spadek 0, brak kierunku; różnica 0', () => {
    const s = siatkaZListy(
      ORIGIN[0] - 2000,
      ORIGIN[1] - 2000,
      1000,
      10,
      10,
      new Array<number>(100).fill(120_000),
    );
    const site = { boundary: prost(5000, 5000), origin2180: ORIGIN };
    const w = ok(spadek(s, site));
    expect(w).toMatchObject({
      sredniSetne: 0,
      najwiekszySetne: 0,
      kierunekSiatkiSetne: null,
      kierunekGeograficznySetne: null,
      kierunekNajwiekszegoSetne: null,
    });
    expect(ok(roznicaWysokosci(s, site)).roznicaMm).toBe(0);
  });

  it('własność: różnica wysokości ≥ 0, min ≤ max i obejmuje wysokość w każdym wierzchołku granicy', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 90_000, max: 130_000 }), { minLength: 64, maxLength: 64 }),
        (h) => {
          const s = siatkaZListy(ORIGIN[0] - 3000, ORIGIN[1] - 3000, 1000, 8, 8, h);
          const site = { boundary: prost(2500, 1500), origin2180: ORIGIN };
          const r = ok(roznicaWysokosci(s, site));
          expect(r.roznicaMm).toBe(r.maxMm - r.minMm);
          expect(r.roznicaMm).toBeGreaterThanOrEqual(0);
          for (const [x, y] of site.boundary) {
            const v = wysokoscW(s, [x + ORIGIN[0], y + ORIGIN[1]]) as number;
            expect(v).toBeGreaterThanOrEqual(r.minMm);
            expect(v).toBeLessThanOrEqual(r.maxMm);
          }
        },
      ),
    );
  });

  it('bez origin2180, bez danych i poza siatką: błędy (nie wyjątki)', () => {
    const s = siatkaZListy(0, 0, 1000, 3, 3, new Array<number>(9).fill(1000));
    const bez = { boundary: prost(100, 100) };
    for (const w of [
      roznicaWysokosci(s, bez),
      spadek(s, bez),
      posadowienie(s, bez, prost(10, 10)),
    ]) {
      expect(w.ok).toBe(false);
      if (!w.ok) expect(w.blad).toContain('Zaimportuj granicę z ULDK');
    }
    const daleko = {
      boundary: prost(100, 100),
      origin2180: [90_000_000, 90_000_000] as [number, number],
    };
    expect(roznicaWysokosci(s, daleko).ok).toBe(false);
    expect(spadek(s, daleko).ok).toBe(false);
    const wszystkoBrak = siatkaZListy(0, 0, 1000, 3, 3, new Array<null>(9).fill(null));
    const wd = { boundary: prost(2000, 2000), origin2180: [0, 0] as [number, number] };
    expect(roznicaWysokosci(wszystkoBrak, wd).ok).toBe(false);
    expect(spadek(wszystkoBrak, wd).ok).toBe(false);
  });
});

describe('posadowienie: najwyższy teren pod obrysem', () => {
  const s = siatkaZListy(
    ORIGIN[0] - 5000,
    ORIGIN[1] - 5000,
    1000,
    14,
    14,
    Array.from(
      { length: 196 },
      (_, idx) => 100_000 + 40 * (idx % 14) + 25 * Math.floor(idx / 14) + ((idx * 7919) % 13),
    ),
  );
  const site = {
    boundary: [
      [0, 0],
      [9000, 0],
      [9000, 9000],
      [0, 9000],
    ] as [number, number][],
    origin2180: ORIGIN,
  };

  it('wzorzec ręczny: wierzchołki i węzły wewnątrz (maksimum na krawędzi obrysu)', () => {
    // obrys 2 × 2 m dokładnie na węzłach: (1000..3000, 1000..3000) względem origin + 875/544 → wierzchołki dwuliniowo
    const obrys: Poligon = [
      [125, 456],
      [3125, 456],
      [3125, 3456],
      [125, 3456],
    ];
    const w = ok(posadowienie(s, site, obrys));
    const probki = [
      ...obrys.map(([x, y]) => wysokoscW(s, [x + ORIGIN[0], y + ORIGIN[1]]) as number),
    ];
    for (let i = 0; i < 14; i++) {
      for (let j = 0; j < 14; j++) {
        const e = s.e0Mm + i * 1000 - ORIGIN[0];
        const n = s.n0Mm + j * 1000 - ORIGIN[1];
        if (e >= 125 && e <= 3125 && n >= 456 && n <= 3456) probki.push(s.h[j * 14 + i] as number);
      }
    }
    expect(w).toBe(Math.max(...probki));
  });

  it('własność: posadowienie ≥ wysokość w każdym wierzchołku i w każdym węźle pod obrysem', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4000 }),
        fc.integer({ min: 0, max: 4000 }),
        fc.integer({ min: 500, max: 4000 }),
        fc.integer({ min: 500, max: 4000 }),
        (x, y, w, h) => {
          const obrys: Poligon = [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h],
          ];
          const p = ok(posadowienie(s, site, obrys));
          for (const [vx, vy] of obrys)
            expect(p).toBeGreaterThanOrEqual(
              wysokoscW(s, [vx + ORIGIN[0], vy + ORIGIN[1]]) as number,
            );
          for (let i = 0; i < 14; i++) {
            for (let j = 0; j < 14; j++) {
              const e = s.e0Mm + i * 1000 - ORIGIN[0];
              const n = s.n0Mm + j * 1000 - ORIGIN[1];
              if (e >= x && e <= x + w && n >= y && n <= y + h)
                expect(p).toBeGreaterThanOrEqual(s.h[j * 14 + i] as number);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('brak danych pod obrysem (wierzchołek albo węzeł wewnątrz) i obrys poza siatką → błąd', () => {
    const obrys: Poligon = [
      [0, 0],
      [4000, 0],
      [4000, 4000],
      [0, 4000],
    ];
    expect(ok(posadowienie(s, site, obrys))).toBeGreaterThan(100_000);
    const h = Array.from(s.h, (v, i) => (i === 7 * 14 + 7 ? null : v));
    const z = siatkaZListy(s.e0Mm, s.n0Mm, 1000, 14, 14, h);
    const wezelWObrysie = [
      [1500, 1500],
      [2500, 1500],
      [2500, 2500],
      [1500, 2500],
    ] as Poligon;
    expect(posadowienie(z, site, wezelWObrysie).ok).toBe(false); // węzeł (7, 7) = lokalnie (2000, 2000) wewnątrz
    expect(
      posadowienie(s, site, [
        [-9_000_000, 0],
        [-8_000_000, 0],
        [-8_000_000, 1000],
      ]).ok,
    ).toBe(false);
    expect(
      posadowienie(s, site, [
        [0, 0],
        [1000, 0],
      ]).ok,
    ).toBe(false); // za mało wierzchołków
  });
});
