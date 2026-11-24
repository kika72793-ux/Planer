import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import { ProjektSchemat, opiszBledy, type Projekt } from '@/projekt/schemat';
import { MIGRACJE, migruj } from '@/zapis/migracje';

// E15-01a (ADR-040): migracja 13 → 14 — `furniture: []` w każdej kondygnacji każdego domu.

const plik = (nazwa: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../wzorcowe/${nazwa}`, import.meta.url), 'utf8')) as Record<
    string,
    unknown
  >;

const z13na14 = (dane: Record<string, unknown>) => {
  const m = MIGRACJE[13];
  if (!m) throw new Error('brak migracji 13');
  return m(dane);
};

/** 14 → 15 (ADR-041) i 15 → 16 (ADR-042), tylko numer — do walidacji aktualnym schematem. */
const naV15 = (dane: Record<string, unknown>) => {
  const m = MIGRACJE[14];
  const m16 = MIGRACJE[15];
  const m17 = MIGRACJE[16];
  const m18 = MIGRACJE[17];
  const m19 = MIGRACJE[18];
  if (!m || !m16 || !m17 || !m18 || !m19) throw new Error('brak migracji 14–18');
  return m19(m18(m17(m16(m(dane)))));
};

const kondygnacja = (id: string, kind: string, nad: Record<string, unknown> = {}) => ({
  id,
  name: id,
  kind,
  height: 2600,
  slab: 300,
  rooms: [],
  stairs: [],
  ...nad,
});

const domV13 = (id: string, floors: unknown[], nad: Record<string, unknown> = {}) => ({
  id,
  type: 'house',
  pos: [1000, 1000],
  rot: 0,
  size: [8000, 6000],
  height: 6000,
  roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
  walls: [],
  wallThickness: 400,
  floors,
  ...nad,
});

const garaz = {
  id: 'garaz-1',
  type: 'garage',
  pos: [12_000, 1000],
  rot: 0,
  size: [3000, 6000],
  height: 2500,
  roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
  walls: [],
};

const v13 = (objects: unknown[], history: unknown[] = []) => ({
  ...projektDemo(),
  schemaVersion: 13,
  objects,
  history,
});

const bezMebli = (f: Record<string, unknown>) => {
  const { furniture: _, ...reszta } = f;
  return reszta;
};

describe('migracja 13 → 14 (E15-01a, ADR-040): meble', () => {
  it('plik wzorcowy v13 (dom z piętrem, pokoje z wykończeniami, schody L, historia) → oczekiwany v14 przeliczony ręcznie', () => {
    const stary = plik('stary-format-v13-kondygnacje.planer.json');
    expect(stary.schemaVersion).toBe(13);
    const w = migruj(stary);
    if (!w.ok) throw new Error(w.blad.komunikat);
    // Oczekiwany podbity do v16 (ADR-041, ADR-042: tylko numer).
    expect(w.wartosc.zastosowane).toEqual([13, 14, 15, 16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v13-kondygnacje.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('wzorzec v13: historia (addObject, setFloor, setRoom, batch) odtwarza projekt w v14', () => {
    const w = migruj(plik('stary-format-v13-kondygnacje.planer.json'));
    if (!w.ok) throw new Error(w.blad.komunikat);
    const docelowy = ProjektSchemat.parse(w.wartosc.dane);
    expect(new Set(docelowy.history.map((h) => h.op.type))).toEqual(
      new Set(['addObject', 'setFloor', 'setRoom', 'batch']),
    );
    const pusty: Projekt = { ...docelowy, objects: [], history: [] };
    let stan = nowaHistoria(pusty);
    for (const wpis of docelowy.history) {
      const nastepny = wykonaj(stan, wpis.op, new Date(wpis.time));
      if (!nastepny.ok) throw new Error(nastepny.blad.komunikaty.join('\n'));
      stan = nastepny.wartosc;
    }
    expect(stan.projekt).toEqual(docelowy);
  });

  it('każda kondygnacja każdego domu dostaje furniture: []; garaż bez zmian; interiorStyle nie powstaje', () => {
    const dom = domV13('dom-1', [
      kondygnacja('dom-1-piwnica', 'basement'),
      kondygnacja('dom-1-parter', 'ground'),
    ]);
    const dom2 = domV13('dom-2', [kondygnacja('dom-2-parter', 'ground')], { pos: [1000, 9000] });
    const wynik = z13na14(v13([dom, garaz, dom2]));
    expect(wynik.schemaVersion).toBe(14);
    expect(wynik.objects).toEqual([
      {
        ...dom,
        floors: [
          { ...kondygnacja('dom-1-piwnica', 'basement'), furniture: [] },
          { ...kondygnacja('dom-1-parter', 'ground'), furniture: [] },
        ],
      },
      garaz,
      { ...dom2, floors: [{ ...kondygnacja('dom-2-parter', 'ground'), furniture: [] }] },
    ]);
    expect((wynik.objects as Record<string, unknown>[]).some((o) => 'interiorStyle' in o)).toBe(
      false,
    );
    const p = ProjektSchemat.safeParse(naV15(wynik));
    expect(p.success ? [] : opiszBledy(p.error)).toEqual([]);
  });

  it('historia: addObject z domem (także w batch) dostaje meble; setFloor, garaż i inne operacje bez zmian', () => {
    const czas = '2026-11-08T10:00:00.000Z';
    const dom = domV13('dom-1', [kondygnacja('dom-1-parter', 'ground')]);
    const setFloor = {
      type: 'setFloor',
      objectId: 'dom-1',
      floor: { id: 'dom-1-pietro', name: 'Piętro', kind: 'upper', height: 2500, slab: 250 },
    };
    const setRoom = {
      type: 'setRoom',
      objectId: 'dom-1',
      floorId: 'dom-1-parter',
      room: { id: 'pokoj-1', at: [1000, 1000] },
    };
    const wynik = z13na14(
      v13(
        [dom],
        [
          { op: { type: 'addObject', object: dom }, time: czas },
          { op: setFloor, time: czas },
          {
            op: {
              type: 'batch',
              ops: [
                { type: 'addObject', object: { ...dom, id: 'dom-2' } },
                { type: 'addObject', object: garaz },
                setRoom,
              ],
            },
            time: czas,
          },
          { op: { type: 'addObject', object: garaz }, time: czas },
          { op: { type: 'removeObject', id: 'dom-2' }, time: czas },
        ],
      ),
    );
    const zMeblami = (d: Record<string, unknown>) => ({
      ...d,
      floors: [{ ...kondygnacja('dom-1-parter', 'ground'), furniture: [] }],
    });
    expect((wynik.history as { op: unknown }[]).map((w) => w.op)).toEqual([
      { type: 'addObject', object: zMeblami(dom) },
      setFloor,
      {
        type: 'batch',
        ops: [
          { type: 'addObject', object: zMeblami({ ...dom, id: 'dom-2' }) },
          { type: 'addObject', object: garaz },
          setRoom,
        ],
      },
      { type: 'addObject', object: garaz },
      { type: 'removeObject', id: 'dom-2' },
    ]);
  });

  it('meble już zapisane zostają; dziwne dane nie wywracają migracji', () => {
    const mebel = {
      id: 'm1',
      catalogId: 'lozko-160',
      pos: [0, 0],
      rot: 0,
      size: [1600, 2000, 900],
    };
    const dom = domV13('dom-1', [
      kondygnacja('dom-1-parter', 'ground', { furniture: [mebel] }),
      null,
      'x',
    ]);
    expect(z13na14(v13([dom])).objects).toEqual([
      domV13('dom-1', [kondygnacja('dom-1-parter', 'ground', { furniture: [mebel] }), null, 'x']),
    ]);
    expect(z13na14({ schemaVersion: 13 })).toEqual({ schemaVersion: 14 });
    expect(z13na14({ schemaVersion: 13, objects: 'zle', history: 'zla' })).toEqual({
      schemaVersion: 14,
      objects: 'zle',
      history: 'zla',
    });
    const dziwne = {
      schemaVersion: 13,
      objects: [null, 5, { id: 'd', type: 'house' }, { id: 'e', type: 'house', floors: 'x' }],
      history: [
        null,
        { op: null },
        { op: { type: 'batch', ops: 'x' } },
        { op: { type: 'batch', ops: [null, { type: 'addObject' }] } },
        { op: { type: 'addObject' } },
        { op: { type: 'addObject', object: 7 } },
      ],
    };
    expect(z13na14(dziwne)).toEqual({ ...dziwne, schemaVersion: 14 });
    // `addObject` bez obiektu domu zostaje tym samym obiektem (bez dopisanego `object`).
    const ops = (z13na14(dziwne).history as { op: unknown }[]).map((w) => w?.op);
    expect(ops[4]).toBe(dziwne.history[4]?.op);
    expect(Object.keys(ops[4] as object)).toEqual(['type']);
  });

  it('demo w v13 → demo w v14 (jedyna różnica: furniture w parterze)', () => {
    const demo = projektDemo();
    const stare = {
      ...demo,
      schemaVersion: 13,
      objects: demo.objects.map((o) =>
        o.type === 'house'
          ? { ...o, floors: o.floors.map((f) => bezMebli(f as unknown as Record<string, unknown>)) }
          : o,
      ),
    };
    expect(naV15(z13na14(stare))).toEqual(demo);
  });

  it('plik wersji 14 dla aplikacji znającej schemat 13 — „nowsza-wersja”', () => {
    const w = migruj(projektDemo(), MIGRACJE, 13);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('własność: dowolny poprawny projekt v13 → poprawny v14 (E15-01a)', () => {
  /** Rodzaje kondygnacji od dołu: piwnice, parter, piętra, poddasze (najwyżej jedno). */
  const rodzaje = fc
    .record({
      piwnice: fc.integer({ min: 0, max: 1 }),
      pietra: fc.integer({ min: 0, max: 2 }),
      poddasze: fc.boolean(),
    })
    .map(({ piwnice, pietra, poddasze }) => [
      ...Array.from({ length: piwnice }, () => 'basement'),
      'ground',
      ...Array.from({ length: pietra }, () => 'upper'),
      ...(poddasze ? ['attic'] : []),
    ]);
  const wykonczenie = fc.option(
    fc.record({
      material: fc.constantFrom('deska-dab', 'plytki-gres-grafit', 'farba-biala'),
      color: fc.constantFrom('#a0522d', '#ffffff'),
    }),
    { nil: undefined },
  );
  const kondygnacjaLosowa = fc.record({
    height: fc.integer({ min: 1800, max: 6000 }),
    slab: fc.integer({ min: 0, max: 1000 }),
    pokoje: fc.array(
      fc.record({
        at: fc.tuple(fc.integer({ min: 0, max: 8000 }), fc.integer({ min: 0, max: 6000 })),
        use: fc.constantFrom('living', 'bedroom', 'kitchen', 'bathroom'),
        floorFinish: wykonczenie,
      }),
      { maxLength: 3 },
    ),
    schody: fc.option(
      fc.record({
        kind: fc.constantFrom('straight', 'l', 'winder'),
        rot: fc.integer({ min: 0, max: 35_999 }),
        risers: fc.integer({ min: 4, max: 20 }),
      }),
      { nil: undefined },
    ),
  });
  const domLosowy = (n: number) =>
    rodzaje.chain((kinds) =>
      fc
        .array(kondygnacjaLosowa, { minLength: kinds.length, maxLength: kinds.length })
        .map((losowe) => {
          const id = `dom-${n}`;
          const floors = kinds.map((kind, i) => {
            const k = losowe[i] as (typeof losowe)[number];
            const ostatnia = i === kinds.length - 1;
            return {
              id: `${id}-k${i}`,
              name: `Kondygnacja ${i}`,
              kind,
              height: k.height,
              slab: k.slab,
              rooms: k.pokoje.map((r, j) => ({
                id: `${id}-pokoj-${i}-${j}`,
                at: r.at,
                use: r.use,
                ...(r.floorFinish && { floorFinish: r.floorFinish }),
              })),
              stairs:
                k.schody && !ostatnia
                  ? [
                      {
                        id: `${id}-schody-${i}`,
                        pos: [1000, 1000],
                        rot: k.schody.rot,
                        kind: k.schody.kind,
                        width: 900,
                        risers: k.schody.risers,
                        going: 250,
                        ...(k.schody.kind !== 'straight' && { turn: 'left', split: 2 }),
                      },
                    ]
                  : [],
            };
          });
          const height = floors.reduce((s, f) => s + f.height + f.slab, 0);
          return domV13(id, floors, {
            pos: [1000, 1000 + n * 10_000],
            height,
            walls: [
              {
                side: 0,
                openings: floors.map((f, i) => ({
                  id: `${id}-okno-${i}`,
                  kind: 'window',
                  at: 500,
                  width: 1200,
                  height: 1500,
                  sill: 0,
                  floor: f.id,
                })),
              },
            ],
          });
        }),
    );
  const projektLosowy = fc
    .integer({ min: 1, max: 3 })
    .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => domLosowy(i + 1)), fc.boolean()))
    .map((lista) => {
      const zGarazem = lista.at(-1) as boolean;
      const domy = lista.slice(0, -1) as ReturnType<typeof domV13>[];
      const czas = '2026-11-08T10:00:00.000Z';
      const obiekty = zGarazem ? [...domy, { ...garaz, pos: [30_000, 1000] }] : domy;
      const historia = obiekty.map((o, i) =>
        i % 2 === 0
          ? { op: { type: 'addObject', object: o }, time: czas }
          : { op: { type: 'batch', ops: [{ type: 'addObject', object: o }] }, time: czas },
      );
      return {
        ...v13(obiekty, historia),
        site: {
          ...projektDemo().site,
          boundary: [
            [0, 0],
            [40_000, 0],
            [40_000, 40_000],
            [0, 40_000],
          ],
        },
      };
    });

  it('migracja 13 → 14 zachowuje poprawność (także historii) i zmienia tylko numer i meble', () => {
    fc.assert(
      fc.property(projektLosowy, (stary) => {
        const w = migruj(stary);
        if (!w.ok) throw new Error(w.blad.komunikat);
        expect(w.wartosc.zastosowane).toEqual([13, 14, 15, 16, 17, 18]);
        const p = ProjektSchemat.safeParse(w.wartosc.dane);
        expect(p.success ? [] : opiszBledy(p.error)).toEqual([]);
        // Po usunięciu `furniture` (i numeru) zostaje dokładnie plik v13.
        const usun = (x: unknown): unknown => {
          if (Array.isArray(x)) return x.map(usun);
          if (typeof x !== 'object' || x === null) return x;
          return Object.fromEntries(
            Object.entries(x)
              .filter(([k]) => k !== 'furniture')
              .map(([k, v]) => [k, usun(v)]),
          );
        };
        expect(usun({ ...(w.wartosc.dane as object), schemaVersion: 13 })).toEqual(stary);
      }),
      { numRuns: 150 },
    );
  });
});
