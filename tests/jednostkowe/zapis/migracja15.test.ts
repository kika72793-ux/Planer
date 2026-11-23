import { readdirSync, readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import { ProjektSchemat, opiszBledy, type Projekt } from '@/projekt/schemat';
import { MIGRACJE, migruj } from '@/zapis/migracje';

// E16-01a (ADR-041): migracja 14 → 15 — tylko numer wersji (`construction` opcjonalne).

const KATALOG = new URL('../../wzorcowe/', import.meta.url);
const plik = (nazwa: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(nazwa, KATALOG), 'utf8')) as Record<string, unknown>;

const z14na15 = (dane: Record<string, unknown>) => {
  const m = MIGRACJE[14];
  if (!m) throw new Error('brak migracji 14');
  return m(dane);
};

/** 15 → 16 (ADR-042) i 16 → 17 (ADR-047), tylko numer — do porównań z aktualnym schematem. */
const naV16 = (dane: Record<string, unknown>) => {
  const m = MIGRACJE[15];
  const m17 = MIGRACJE[16];
  const m18 = MIGRACJE[17];
  const m19 = MIGRACJE[18];
  if (!m || !m17 || !m18 || !m19) throw new Error('brak migracji 15–18');
  return m19(m18(m17(m(dane))));
};

describe('migracja 14 → 15 (E16-01a, ADR-041): plan budowy', () => {
  it('plik wzorcowy v14 (meble, styl, procedury, lista kontrolna, historia) → oczekiwany v15 przeliczony ręcznie', () => {
    const stary = plik('stary-format-v14-meble.planer.json');
    expect(stary.schemaVersion).toBe(14);
    const w = migruj(stary);
    if (!w.ok) throw new Error(w.blad.komunikat);
    // Oczekiwany podbity do v16 (ADR-042: tylko numer).
    expect(w.wartosc.zastosowane).toEqual([14, 15, 16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v14-meble.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
    expect('construction' in (w.wartosc.dane as object)).toBe(false);
  });

  it('wzorzec v14: historia (setFurniture, batch, setInteriorStyle, procedura, lista) odtwarza projekt', () => {
    const w = migruj(plik('stary-format-v14-meble.planer.json'));
    if (!w.ok) throw new Error(w.blad.komunikat);
    const docelowy = ProjektSchemat.parse(w.wartosc.dane);
    expect(new Set(docelowy.history.map((h) => h.op.type))).toEqual(
      new Set([
        'addObject',
        'setFloor',
        'setRoom',
        'batch',
        'setFurniture',
        'setProcedure',
        'setChecklistStep',
      ]),
    );
    const { procedures: _p, checklist: _c, ...bezWyborow } = docelowy;
    const pusty: Projekt = { ...bezWyborow, objects: [], history: [] };
    let stan = nowaHistoria(pusty);
    for (const wpis of docelowy.history) {
      const nastepny = wykonaj(stan, wpis.op, new Date(wpis.time));
      if (!nastepny.ok) throw new Error(nastepny.blad.komunikaty.join('\n'));
      stan = nastepny.wartosc;
    }
    expect(stan.projekt).toEqual(docelowy);
  });

  it('zmienia tylko numer — także historię i dziwne dane zostawia bez zmian', () => {
    const v14 = { ...projektDemo(), schemaVersion: 14 };
    expect(naV16(z14na15(v14))).toEqual(projektDemo());
    expect(z14na15({ schemaVersion: 14, objects: 'zle', history: [null] })).toEqual({
      schemaVersion: 15,
      objects: 'zle',
      history: [null],
    });
  });

  it('plik wersji 15 z planem budowy dla aplikacji znającej schemat 14 — „nowsza-wersja”', () => {
    const v15 = {
      ...projektDemo(),
      schemaVersion: 15,
      construction: { processId: 'dom-jednorodzinny', steps: {}, contractors: [], journal: [] },
    };
    expect(ProjektSchemat.safeParse(naV16(v15)).success).toBe(true);
    const w = migruj(v15, MIGRACJE, 14);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('własność: dowolny poprawny projekt v14 → poprawny v15 (E16-01a)', () => {
  // Poprawne projekty v14: wszystkie bieżące wzorce (v16 bez `construction` i `costs` = v14
  // z innym numerem) z losowymi meblami, stylem wnętrza, procedurami i listą kontrolną.
  const wzorce = readdirSync(KATALOG)
    .filter((p) => p.endsWith('.planer.json'))
    .map((p) => plik(p))
    .filter((d) => d.schemaVersion === 19 && !('construction' in d) && !('costs' in d))
    .map((d) => ({ ...d, schemaVersion: 14 }) as Record<string, unknown>);

  const dodatki = fc.record({
    meble: fc.array(
      fc.record({
        pos: fc.tuple(fc.integer({ min: -5000, max: 20_000 }), fc.integer({ min: 0, max: 20_000 })),
        rot: fc.integer({ min: 0, max: 35_999 }),
        w: fc.integer({ min: 50, max: 6000 }),
        h: fc.integer({ min: 5, max: 3500 }),
      }),
      { maxLength: 5 },
    ),
    styl: fc.option(fc.constantFrom('loft', 'skandynawski'), { nil: undefined }),
    procedura: fc.option(fc.constantFrom('exempt', 'notification', 'permit'), { nil: undefined }),
    kroki: fc.subarray(['projekt', 'odbior', 'wypis-mpzp-wz']),
  });

  it('migracja 14 → 15 (→ 16) zachowuje poprawność i zmienia tylko numer', () => {
    expect(wzorce.length).toBeGreaterThan(20);
    fc.assert(
      fc.property(fc.constantFrom(...wzorce), dodatki, (wzorzec, x) => {
        const dane = structuredClone(wzorzec) as {
          objects: { id: string; type: string; interiorStyle?: string; floors?: unknown[] }[];
          procedures?: Record<string, string>;
          checklist?: string[];
        } & Record<string, unknown>;
        const dom = dane.objects.find((o) => o.type === 'house');
        if (dom) {
          const parter = dom.floors?.[0] as { furniture: unknown[] };
          x.meble.forEach((m, i) =>
            parter.furniture.push({
              id: `mebel-wl-${i}`,
              catalogId: 'szafka-dolna-600',
              pos: m.pos,
              rot: m.rot,
              size: [m.w, 600, m.h],
            }),
          );
          if (x.styl) dom.interiorStyle = x.styl;
          if (x.procedura) dane.procedures = { [dom.id]: x.procedura };
        }
        if (x.kroki.length > 0) dane.checklist = x.kroki;
        const w = migruj(dane);
        if (!w.ok) throw new Error(w.blad.komunikat);
        expect(w.wartosc.zastosowane).toEqual([14, 15, 16, 17, 18]);
        expect(w.wartosc.dane).toEqual({ ...dane, schemaVersion: 19 });
        const p = ProjektSchemat.safeParse(w.wartosc.dane);
        expect(p.success ? [] : opiszBledy(p.error)).toEqual([]);
      }),
      { numRuns: 150 },
    );
  });
});
