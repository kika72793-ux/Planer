import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { ProjektSchemat, opiszBledy } from '@/projekt/schemat';
import { MIGRACJE, migruj } from '@/zapis/migracje';

const plik = (nazwa: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../wzorcowe/${nazwa}`, import.meta.url), 'utf8')) as Record<
    string,
    unknown
  >;

const z12na13 = (dane: Record<string, unknown>) => {
  const m = MIGRACJE[12];
  if (!m) throw new Error('brak migracji 12');
  return m(dane);
};

/**
 * 13 → 14 (ADR-040, tylko `furniture: []`), 14 → 15 (ADR-041) i 15 → 16 (ADR-042, tylko numer) — do walidacji
 * aktualnym schematem.
 */
const naV14 = (dane: Record<string, unknown>) => {
  const m = MIGRACJE[13];
  const m15 = MIGRACJE[14];
  const m16 = MIGRACJE[15];
  const m17 = MIGRACJE[16];
  const m18 = MIGRACJE[17];
  const m19 = MIGRACJE[18];
  if (!m || !m15 || !m16 || !m17 || !m18 || !m19) throw new Error('brak migracji 13–18');
  return m19(m18(m17(m16(m15(m(dane))))));
};

const parter = (id: string, height: number) => ({
  id,
  name: 'Parter',
  kind: 'ground',
  height,
  slab: 0,
  rooms: [],
  stairs: [],
});

const domV12 = (id: string, nad: Record<string, unknown> = {}) => ({
  id,
  type: 'house',
  pos: [1000, 1000],
  rot: 0,
  size: [8000, 6000],
  height: 3000,
  roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
  walls: [],
  ...nad,
});

const v12 = (objects: unknown[], history: unknown[] = []) => ({
  ...projektDemo(),
  schemaVersion: 12,
  objects,
  history,
});

describe('migracja 12 → 13 (E13-01a, ADR-039): kondygnacje', () => {
  it('plik wzorcowy v12 (dom „L”, ściany działowe, garaż, historia) → oczekiwany v13 przeliczony ręcznie (zapisany w v16)', () => {
    const stary = plik('stary-format-v12-dzialowe.planer.json');
    expect(stary.schemaVersion).toBe(12);
    const w = migruj(stary);
    if (!w.ok) throw new Error(w.blad.komunikat);
    // Oczekiwany podbity do v16 (ADR-040: tylko `furniture: []` w kondygnacjach; ADR-041, ADR-042: numer).
    expect(w.wartosc.zastosowane).toEqual([12, 13, 14, 15, 16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v12-dzialowe.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('dom: grubość 400, jeden parter o wysokości domu, otwory na parterze; garaż i ściana działowa bez zmian', () => {
    const okno = { id: 'okno-1', kind: 'window', at: 1000, width: 1200, height: 1500, sill: 900 };
    const garaz = {
      ...domV12('garaz-1'),
      type: 'garage',
      walls: [{ side: 0, openings: [okno] }],
    };
    const sciana = {
      id: 'sciana-1',
      type: 'partition',
      points: [
        [2000, 2000],
        [6000, 2000],
      ],
      thickness: 120,
      height: 2700,
      doors: [],
    };
    const wynik = z12na13(
      v12([domV12('dom-1', { walls: [{ side: 0, openings: [okno] }] }), garaz, sciana]),
    );
    expect(wynik.schemaVersion).toBe(13);
    expect(wynik.objects).toEqual([
      {
        ...domV12('dom-1', {
          walls: [{ side: 0, openings: [{ ...okno, floor: 'dom-1-parter' }] }],
        }),
        wallThickness: 400,
        floors: [parter('dom-1-parter', 3000)],
      },
      garaz,
      sciana,
    ]);
    expect(ProjektSchemat.safeParse(naV14(wynik)).success).toBe(true);
  });

  it('kolizja id parteru z innym id w projekcie → „-2”, „-3”… deterministycznie, w kolejności obiektów', () => {
    const sciana = (id: string) => ({
      id,
      type: 'partition',
      points: [
        [0, 0],
        [1000, 0],
      ],
      thickness: 120,
      height: 2700,
      doors: [],
    });
    const wynik = z12na13(
      v12([
        sciana('dom-1-parter'),
        domV12('dom-1'),
        sciana('dom-1-parter-2'),
        // Dom o id „dom-1-parter-3” zajmuje też kandydata „-3” dla pierwszego domu.
        domV12('dom-1-parter-3'),
        domV12('dom-2', { pos: [10_000, 10_000] }),
      ]),
    );
    const floors = (wynik.objects as { floors?: { id: string }[] }[]).map((o) =>
      o.floors?.map((f) => f.id),
    );
    expect(floors).toEqual([
      undefined,
      ['dom-1-parter-4'],
      undefined,
      ['dom-1-parter-3-parter'],
      ['dom-2-parter'],
    ]);
    const w = ProjektSchemat.safeParse(naV14(wynik));
    expect(w.success ? [] : opiszBledy(w.error)).toEqual([]);
    expect(z12na13(v12([sciana('dom-1-parter'), domV12('dom-1')]))).toEqual(
      z12na13(v12([sciana('dom-1-parter'), domV12('dom-1')])),
    );
  });

  it('wysokość parteru przycięta do 1800…6000 mm (granice schematu 13); dom bez liczbowej wysokości — bez zmian', () => {
    const h = (height: unknown) =>
      (z12na13(v12([domV12('d', { height })])).objects as { floors: { height: unknown }[] }[])[0]
        ?.floors[0]?.height;
    expect(h(9000)).toBe(6000);
    expect(h(1500)).toBe(1800);
    expect(h(2700)).toBe(2700);
    expect(h('x')).toBe('x');
    const wysoki = z12na13(v12([domV12('d', { height: 9000 })]));
    expect(ProjektSchemat.safeParse(naV14(wysoki)).success).toBe(true);
  });

  it('historia: addObject z domem, setOpening na domie (także w batch, także usuniętym), garaż bez zmian', () => {
    const okno = { id: 'okno-1', kind: 'window', at: 0, width: 1000, height: 1000, sill: 900 };
    const czas = '2026-11-01T10:00:00.000Z';
    const garaz = { ...domV12('garaz-1'), type: 'garage' };
    const wynik = z12na13(
      v12(
        [domV12('dom-1'), garaz],
        [
          { op: { type: 'addObject', object: domV12('dom-1') }, time: czas },
          { op: { type: 'setOpening', objectId: 'dom-1', side: 0, opening: okno }, time: czas },
          { op: { type: 'setOpening', objectId: 'garaz-1', side: 0, opening: okno }, time: czas },
          {
            op: {
              type: 'batch',
              ops: [{ type: 'setOpening', objectId: 'dom-9', side: 0, opening: okno }],
            },
            time: czas,
          },
          { op: { type: 'addObject', object: { ...garaz, id: 'garaz-2' } }, time: czas },
          { op: { type: 'setOpening', objectId: 'garaz-2', side: 0, opening: okno }, time: czas },
          { op: { type: 'removeObject', id: 'garaz-2' }, time: czas },
          { op: { type: 'move', id: 'dom-1', to: [0, 0] }, time: czas },
        ],
      ),
    );
    const ops = (wynik.history as { op: Record<string, unknown> }[]).map((w) => w.op);
    expect(ops[0]).toEqual({
      type: 'addObject',
      object: { ...domV12('dom-1'), wallThickness: 400, floors: [parter('dom-1-parter', 3000)] },
    });
    expect(ops[1]).toMatchObject({ opening: { floor: 'dom-1-parter' } });
    expect(ops[2]).toEqual({ type: 'setOpening', objectId: 'garaz-1', side: 0, opening: okno });
    // Obiektu nie ma ani w projekcie, ani w historii — przyjmujemy dom (ADR-039).
    expect(ops[3]).toEqual({
      type: 'batch',
      ops: [
        {
          type: 'setOpening',
          objectId: 'dom-9',
          side: 0,
          opening: { ...okno, floor: 'dom-9-parter' },
        },
      ],
    });
    // Garaż usunięty — typ z addObject w historii.
    expect(ops[5]).toEqual({ type: 'setOpening', objectId: 'garaz-2', side: 0, opening: okno });
    expect(ops[7]).toEqual({ type: 'move', id: 'dom-1', to: [0, 0] });
    expect(ProjektSchemat.safeParse(naV14(wynik)).success).toBe(true);
  });

  it('dane już w formacie 13 (np. dom z kondygnacjami) zostają; dziwne dane nie wywracają migracji', () => {
    const demo = { ...projektDemo(), schemaVersion: 12 };
    expect(z12na13(demo)).toEqual({ ...projektDemo(), schemaVersion: 13 });
    expect(z12na13({ schemaVersion: 12 })).toEqual({ schemaVersion: 13 });
    expect(z12na13({ schemaVersion: 12, objects: 'zle', history: 'zla' })).toEqual({
      schemaVersion: 13,
      objects: 'zle',
      history: 'zla',
    });
    expect(
      z12na13({
        schemaVersion: 12,
        objects: [null, { id: 'd', type: 'house', walls: [null, { side: 0 }, { openings: [1] }] }],
        history: [
          null,
          { op: null },
          { op: { type: 'batch', ops: 'x' } },
          { op: { type: 'addObject' } },
        ],
      }),
    ).toEqual({
      schemaVersion: 13,
      objects: [
        null,
        {
          id: 'd',
          type: 'house',
          walls: [null, { side: 0 }, { openings: [1] }],
          wallThickness: 400,
          floors: [parter('d-parter', undefined as unknown as number)],
        },
      ],
      history: [
        null,
        { op: null },
        { op: { type: 'batch', ops: 'x' } },
        { op: { type: 'addObject' } },
      ],
    });
  });

  it('plik wersji 13 dla aplikacji znającej schemat 12 — „nowsza-wersja”', () => {
    const w = migruj(projektDemo(), MIGRACJE, 12);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('własność: dowolny poprawny projekt v12 → poprawny v13 (E13-01a)', () => {
  const id = fc.constantFrom(
    'dom-1',
    'dom-2',
    'dom-1-parter',
    'a',
    'garaz-1',
    'sciana-1',
    'x-parter',
  );
  /** Otwory bez nachodzenia na ścianie długości `dl` (kolejne odcinki). */
  const otwory = (dl: number, h: number, prefiks: string) =>
    fc
      .array(
        fc.record({
          przerwa: fc.integer({ min: 0, max: 2000 }),
          width: fc.integer({ min: 300, max: 2000 }),
          drzwi: fc.boolean(),
        }),
        { maxLength: 4 },
      )
      .map((lista) => {
        let at = 0;
        const wynik: Record<string, unknown>[] = [];
        lista.forEach((o, i) => {
          const start = at + o.przerwa;
          if (start + o.width > dl) return;
          at = start + o.width;
          wynik.push({
            id: `${prefiks}-${i}`,
            kind: o.drzwi ? 'door' : 'window',
            at: start,
            width: o.width,
            height: Math.min(h, 1500),
            sill: 0,
          });
        });
        return wynik;
      });
  const budynek = (typ: 'house' | 'garage' | 'outbuilding') =>
    fc
      .record({
        w: fc.integer({ min: 3000, max: 20_000 }),
        d: fc.integer({ min: 3000, max: 20_000 }),
        height: fc.integer({ min: 1, max: 15_000 }),
        rot: fc.integer({ min: 0, max: 35_999 }),
      })
      .chain((b) =>
        fc.tuple(otwory(b.w, b.height, 's0'), otwory(b.d, b.height, 's1')).map(([o0, o1]) => ({
          type: typ,
          pos: [1000, 1000],
          rot: b.rot,
          size: [b.w, b.d],
          height: b.height,
          roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
          walls: [
            { side: 0, openings: o0 },
            { side: 1, openings: o1 },
          ],
        })),
      );
  const sciana = fc.record({
    type: fc.constant('partition'),
    points: fc.constant([
      [2000, 2000],
      [5000, 2000],
    ]),
    thickness: fc.integer({ min: 50, max: 300 }),
    height: fc.integer({ min: 1000, max: 4000 }),
    doors: fc.constant([{ id: 'd1', at: 0, width: 900 }]),
  });
  const obiekty = fc
    .array(
      fc.tuple(id, fc.oneof(budynek('house'), budynek('garage'), budynek('outbuilding'), sciana)),
      { maxLength: 6 },
    )
    .map((lista) => {
      // Id obiektów unikalne (warunek poprawności v12).
      const widziane = new Set<string>();
      return lista
        .filter(([i]) => !widziane.has(i) && (widziane.add(i), true))
        .map(([i, o]) => ({ ...o, id: i }));
    });

  it('migracja 12 → 13 zachowuje poprawność, także historii', () => {
    fc.assert(
      fc.property(obiekty, (objects) => {
        const czas = '2026-11-01T10:00:00.000Z';
        const historia = objects.flatMap((o) => [
          { op: { type: 'addObject', object: o }, time: czas },
          ...('walls' in o
            ? o.walls.flatMap((s) =>
                s.openings.map((x) => ({
                  op: { type: 'setOpening', objectId: o.id, side: s.side, opening: x },
                  time: czas,
                })),
              )
            : []),
        ]);
        const w = migruj(v12(objects, historia));
        if (!w.ok) throw new Error(w.blad.komunikat);
        const p = ProjektSchemat.safeParse(w.wartosc.dane);
        expect(p.success ? [] : opiszBledy(p.error)).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });
});
