import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { iloczynWektorowy, odlegloscPunktow, type Punkt } from '@/geometria/odcinki';
import { odlegloscOdBrzegu, orientacja, pole, polozeniePunktu } from '@/geometria/wielokat';
import { obrysOkapu, polacieDachu, polacOkna } from '@/projekt/dach';
import { projektDemo } from '@/projekt/demo';
import { zastosuj } from '@/projekt/operacje';
import type { Dach, Dom } from '@/projekt/schemat';

const CZAS = new Date('2026-10-28T12:00:00.000Z');

const demo = (zmiany: Partial<Dom> = {}): Dom => {
  const d = projektDemo().objects[0];
  if (d?.type !== 'house') throw new Error('brak domu demo');
  return { ...structuredClone(d), ...zmiany };
};

const okno = (id: string, pos: [number, number], size: [number, number] = [780, 1180]) => ({
  id,
  pos,
  size,
});

/** Czy wielokąt jest wypukły (obieg przeciwny do ruchu wskazówek zegara). */
const wypukly = (w: Punkt[]) =>
  w.every(
    (p, i) =>
      iloczynWektorowy(p, w[(i + 1) % w.length] as Punkt, w[(i + 2) % w.length] as Punkt) >= 0,
  );

describe('obrys okapu (E2-02)', () => {
  it('kryterium: dom 10 × 10 m z okapem 500 mm ma obrys okapu 11 × 11 m', () => {
    expect(obrysOkapu(demo())).toEqual([
      [4900, 11_500],
      [15_900, 11_500],
      [15_900, 22_500],
      [4900, 22_500],
    ]);
  });

  it('obrócony o 30°: boki 11 m, pole 121 m²', () => {
    const o = obrysOkapu(demo({ rot: 3000 }));
    expect(odlegloscPunktow(o[0] as Punkt, o[1] as Punkt)).toBeCloseTo(11_000, 6);
    expect(odlegloscPunktow(o[1] as Punkt, o[2] as Punkt)).toBeCloseTo(11_000, 6);
    expect(pole(o)).toBeCloseTo(121e6, 0);
  });

  it('bez okapu obrys okapu to obrys ścian', () => {
    const d = demo({ roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] } });
    expect(obrysOkapu(d)).toEqual([
      [5400, 12_000],
      [15_400, 12_000],
      [15_400, 22_000],
      [5400, 22_000],
    ]);
  });
});

describe('połacie', () => {
  const dach = (
    roof: Partial<Dach> & Pick<Dach, 'type'>,
    size: [number, number] = [10_000, 10_000],
  ) =>
    demo({ size, pos: [0, 0], roof: { pitch: 3000, overhang: 0, windows: [], ...roof } as Dach });

  it('dwuspadowy z kalenicą wzdłuż x: połacie S i N, kalenica w połowie głębokości', () => {
    const p = polacieDachu(dach({ type: 'gable', ridge: 'x' }, [12_000, 8000]));
    expect(p.map((x) => x.spadek)).toEqual(['S', 'N']);
    expect(p[0]?.naDzialce).toEqual([
      [0, 0],
      [12_000, 0],
      [12_000, 4000],
      [0, 4000],
    ]);
    expect(p[0]?.okap).toEqual([
      [0, 0],
      [12_000, 0],
    ]);
    expect(p[1]?.kierunekSpadku).toEqual([0, 1]);
  });

  it('dwuspadowy z kalenicą wzdłuż y: połacie W i E', () => {
    const p = polacieDachu(dach({ type: 'gable', ridge: 'y' }));
    expect(p.map((x) => [x.id, x.spadek])).toEqual([
      ['dom-1/dach-W', 'W'],
      ['dom-1/dach-E', 'E'],
    ]);
  });

  it('czterospadowy 12 × 8 m: dwa trapezy, dwa trójkąty, kalenica 4 m wzdłuż x', () => {
    const p = polacieDachu(dach({ type: 'hip' }, [12_000, 8000]));
    expect(p.map((x) => [x.spadek, x.lokalnie.length])).toEqual([
      ['S', 4],
      ['E', 3],
      ['N', 4],
      ['W', 3],
    ]);
    expect(p[0]?.lokalnie).toEqual([
      [0, 0],
      [12_000, 0],
      [8000, 4000],
      [4000, 4000],
    ]);
  });

  it('czterospadowy 8 × 12 m: kalenica wzdłuż y (trójkąty S i N)', () => {
    const p = polacieDachu(dach({ type: 'hip' }, [8000, 12_000]));
    expect(p.map((x) => [x.spadek, x.lokalnie.length])).toEqual([
      ['S', 3],
      ['E', 4],
      ['N', 3],
      ['W', 4],
    ]);
  });

  it('czterospadowy na kwadracie — dach namiotowy z czterech trójkątów', () => {
    const p = polacieDachu(dach({ type: 'hip' }));
    expect(p.map((x) => x.lokalnie.length)).toEqual([3, 3, 3, 3]);
    for (const x of p) expect(pole(x.lokalnie)).toBeCloseTo(25e6, 6);
  });

  it('jednospadowy: jedna połać, okap po stronie spadku; płaski — bez spadku', () => {
    const [s] = polacieDachu(dach({ type: 'shed', fall: 'E', overhang: 300 } as Dach));
    expect(s?.spadek).toBe('E');
    expect(s?.kierunekSpadku).toEqual([1, 0]);
    expect(s?.okap).toEqual([
      [10_300, -300],
      [10_300, 10_300],
    ]);
    const [f] = polacieDachu(dach({ type: 'flat' }));
    expect(f).toMatchObject({ id: 'dom-1/dach', spadek: null, kierunekSpadku: null, okap: null });
  });

  it('obrót domu obraca kierunek spadku (ściana S po obrocie o 90° patrzy na wschód)', () => {
    const d = demo({ rot: 9000 });
    expect(polacieDachu(d)[0]?.kierunekSpadku).toEqual([1, 0]);
  });

  it('własność: połacie wypukłe, w obrysie okapu, bez nakładania (suma pól = pole okapu)', () => {
    const dachy = fc.oneof(
      fc.constant({ type: 'flat' as const }),
      fc.constant({ type: 'hip' as const }),
      fc.constantFrom('N', 'E', 'S', 'W').map((fall) => ({ type: 'shed' as const, fall })),
      fc.constantFrom('x', 'y').map((ridge) => ({ type: 'gable' as const, ridge })),
    );
    fc.assert(
      fc.property(
        dachy,
        fc.tuple(fc.integer({ min: 1000, max: 30_000 }), fc.integer({ min: 1000, max: 30_000 })),
        fc.integer({ min: 0, max: 1500 }),
        fc.integer({ min: 0, max: 35_999 }),
        (roof, size, overhang, rot) => {
          const d = demo({
            size,
            rot,
            roof: { ...roof, pitch: 3000, overhang, windows: [] } as Dach,
          });
          const okap = obrysOkapu(d);
          const polacie = polacieDachu(d);
          let suma = 0;
          for (const p of polacie) {
            expect(orientacja(p.lokalnie)).toBe('przeciwnie');
            expect(wypukly(p.lokalnie)).toBe(true);
            for (const q of p.naDzialce) {
              const w = polozeniePunktu(q, okap);
              // Wierzchołki na brzegu mogą przez zaokrąglenia obrotu wypaść o ułamek mm.
              if (w === 'na-zewnatrz') expect(odlegloscOdBrzegu(q, okap)).toBeLessThan(1e-6);
            }
            suma += pole(p.lokalnie);
          }
          expect(suma).toBeCloseTo(pole(okap), 0);
          // Okap połaci leży na obrysie okapu i jest prostopadły do kierunku spadku.
          for (const p of polacie) {
            if (!p.okap || !p.kierunekSpadku) continue;
            const [a, b] = p.okap;
            const k = p.kierunekSpadku;
            // Recenzja E2-02 (uwaga 2): okap jest krawędzią tej połaci, a połać leży „pod górę”
            // od okapu — zamiana stron spadku (np. W ↔ E) nie przejdzie.
            for (const q of p.okap) expect(odlegloscOdBrzegu(q, p.naDzialce)).toBeLessThan(1e-6);
            const n = p.naDzialce.length;
            const srodek: Punkt = [
              p.naDzialce.reduce((x, q) => x + q[0], 0) / n,
              p.naDzialce.reduce((y, q) => y + q[1], 0) / n,
            ];
            expect((srodek[0] - a[0]) * k[0] + (srodek[1] - a[1]) * k[1]).toBeLessThan(0);
            expect(
              ((b[0] - a[0]) * k[0] + (b[1] - a[1]) * k[1]) / odlegloscPunktow(a, b),
            ).toBeCloseTo(0, 9);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('okna dachowe — kryterium: połać okna jest wyznaczalna (reguła 4 m)', () => {
  it('okno na połaci S dachu dwuspadowego (demo): spadek S, okap połaci, kierunek w układzie działki', () => {
    const d = demo({ roof: { ...demo().roof, windows: [okno('okno-d1', [2000, 1000])] } });
    const p = polacOkna(d, 'okno-d1');
    expect(p?.spadek).toBe('S');
    expect(p?.okap).toEqual([
      [4900, 11_500],
      [15_900, 11_500],
    ]);
    expect(p?.kierunekSpadku).toEqual([0, -1]);
    // Po obrocie domu o 90° ta sama połać opada na wschód.
    expect(polacOkna({ ...d, rot: 9000 }, 'okno-d1')?.kierunekSpadku).toEqual([1, 0]);
  });

  it('okno na połaci N; okno w trójkącie W dachu czterospadowego; świetlik na dachu płaskim', () => {
    const n = demo({ roof: { ...demo().roof, windows: [okno('o', [2000, 7000])] } });
    expect(polacOkna(n, 'o')?.spadek).toBe('N');
    const hip = demo({
      size: [12_000, 8000],
      roof: {
        type: 'hip',
        pitch: 3000,
        overhang: 0,
        windows: [okno('o', [500, 3500], [600, 1000])],
      },
    });
    expect(polacOkna(hip, 'o')?.spadek).toBe('W');
    const plaski = demo({
      roof: { type: 'flat', pitch: 0, overhang: 0, windows: [okno('o', [1000, 1000])] },
    });
    expect(polacOkna(plaski, 'o')).toMatchObject({ spadek: null, id: 'dom-1/dach' });
    expect(polacOkna(plaski, 'nie-ma')).toBeNull();
  });

  it.each([
    ['dwuspadowy, kalenica y', { type: 'gable', ridge: 'y' }, [10_000, 10_000], [1000, 4000], 'W'],
    ['dwuspadowy, kalenica y', { type: 'gable', ridge: 'y' }, [10_000, 10_000], [8000, 4000], 'E'],
    ['czterospadowy 8 × 12 m', { type: 'hip' }, [8000, 12_000], [500, 5000], 'W'],
    ['czterospadowy 8 × 12 m', { type: 'hip' }, [8000, 12_000], [6500, 5000], 'E'],
    ['czterospadowy 8 × 12 m', { type: 'hip' }, [8000, 12_000], [3600, 300], 'S'],
    ['czterospadowy 8 × 12 m', { type: 'hip' }, [8000, 12_000], [3600, 10_500], 'N'],
  ] as const)(
    'okno na połaci: %s (%j), rozmiar %j, okno przy %j → %s',
    (_, roof, size, pos, strona) => {
      const d = demo({
        pos: [0, 0],
        size: [...size],
        roof: {
          ...roof,
          pitch: 3000,
          overhang: 0,
          windows: [okno('o', [...pos], [500, 800])],
        } as Dach,
      });
      expect(polacOkna(d, 'o')?.spadek).toBe(strona);
    },
  );

  it('resize domu, po którym okno dachowe wypada poza połać — odrzucony', () => {
    const z = zastosuj(projektDemo(), zDachemOkno(), CZAS);
    if (!z.ok) throw new Error(z.blad.komunikaty.join('; '));
    const w = zastosuj(
      z.wartosc.projekt,
      { type: 'resize', id: 'dom-1', size: [10_000, 8000] },
      CZAS,
    );
    // Kalenica przesuwa się na y = 4000 i przecina okno (y 3500–4700).
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad.komunikaty.join('; ')).toMatch(/dwóch połaciach/);
  });

  /** Okno w górnej części połaci S demo (y 3500–4700, kalenica na 5000). */
  const zDachemOkno = () => zDachem([okno('o', [2000, 3500], [780, 1200])]);

  const zDachem = (windows: ReturnType<typeof okno>[], roof: Partial<Dach> = {}) => ({
    type: 'setRoof',
    id: 'dom-1',
    roof: { ...demo().roof, ...roof, windows },
  });

  it.each([
    ['przecina kalenicę', [okno('o', [2000, 4500])], /dwóch połaciach/],
    ['wychodzi poza okap', [okno('o', [10_000, 1000])], /poza dach/],
    ['ten sam identyfikator co drzwi', [okno('drzwi-1', [2000, 1000])], /Powtórzony identyfikator/],
    [
      'dwa okna o tym samym identyfikatorze',
      [okno('o', [0, 0]), okno('o', [2000, 0])],
      /Powtórzony/,
    ],
  ])('setRoof z oknem, które %s — odrzucone', (_, okna, komunikat) => {
    const wejscie = projektDemo();
    const w = zastosuj(wejscie, zDachem(okna), CZAS);
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad.komunikaty.join('; ')).toMatch(komunikat);
    expect(wejscie).toEqual(projektDemo());
  });

  it('okno dotykające okapu i kalenicy jest przyjmowane; zmniejszenie okapu, które je wyrzuca — nie', () => {
    // Połać S demo: y od −500 (okap) do 5000 (kalenica).
    const naBrzegu = zDachem([okno('o', [-500, -500], [1000, 5500])]);
    const w = zastosuj(projektDemo(), naBrzegu, CZAS);
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    const mniejszyOkap = zastosuj(
      w.wartosc.projekt,
      zDachem([okno('o', [-500, -500], [1000, 5500])], { overhang: 300 }),
      CZAS,
    );
    expect(mniejszyOkap.ok).toBe(false);
  });

  it('zmiana typu dachu na czterospadowy odrzuca okno, które trafia na naroże', () => {
    // Na dwuspadowym leży na połaci S; na czterospadowym przecina naroże S/W.
    const naRogu = [okno('o', [-400, 0], [1500, 1500])];
    expect(zastosuj(projektDemo(), zDachem(naRogu), CZAS).ok).toBe(true);
    const hip = zastosuj(
      projektDemo(),
      {
        type: 'setRoof',
        id: 'dom-1',
        roof: { type: 'hip', pitch: 3500, overhang: 500, windows: naRogu },
      },
      CZAS,
    );
    expect(!hip.ok && hip.blad.komunikaty.join('; ')).toMatch(/dwóch połaciach/);
  });
});
