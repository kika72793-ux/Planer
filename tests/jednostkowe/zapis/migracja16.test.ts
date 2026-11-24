import { readdirSync, readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import { ProjektSchemat, opiszBledy, type Projekt } from '@/projekt/schemat';
import { MIGRACJE, migruj } from '@/zapis/migracje';

// E17-01a (ADR-042): migracja 15 → 16 — tylko numer wersji (`costs` opcjonalne).

const KATALOG = new URL('../../wzorcowe/', import.meta.url);
const plik = (nazwa: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(nazwa, KATALOG), 'utf8')) as Record<string, unknown>;

const z15na16 = (dane: Record<string, unknown>) => {
  const m = MIGRACJE[15];
  if (!m) throw new Error('brak migracji 15');
  return m(dane);
};

describe('migracja 15 → 16 (E17-01a, ADR-042): kosztorys', () => {
  it('plik wzorcowy v15 (dom piętrowy z meblami, plan budowy, wykonawcy, notatnik, historia) → oczekiwany v16 przeliczony ręcznie', () => {
    const stary = plik('stary-format-v15-budowa.planer.json');
    expect(stary.schemaVersion).toBe(15);
    const w = migruj(stary);
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([15, 16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v15-budowa.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
    expect('costs' in (w.wartosc.dane as object)).toBe(false);
  });

  it('wzorzec v15: ma meble na dwóch kondygnacjach, wykonawców, wpisy ze zdjęciem i kroki budowy', () => {
    const p = ProjektSchemat.parse(plik('stary-format-v15-budowa.oczekiwane.json'));
    const dom = p.objects.find((o) => o.type === 'house');
    expect(dom?.type === 'house' && dom.floors.map((f) => f.furniture.length > 0)).toEqual([
      true,
      true,
    ]);
    expect(p.construction?.contractors.map((k) => k.id)).toEqual(['wyk-1', 'wyk-2']);
    expect(p.construction?.journal.map((j) => j.photos.length)).toEqual([1, 0]);
    expect(Object.keys(p.construction?.steps ?? {})).toHaveLength(3);
  });

  it('wzorzec v15: historia (meble, batch, setConstructionStep, wykonawcy, notatnik) odtwarza projekt', () => {
    const w = migruj(plik('stary-format-v15-budowa.planer.json'));
    if (!w.ok) throw new Error(w.blad.komunikat);
    const docelowy = ProjektSchemat.parse(w.wartosc.dane);
    const rodzaje = new Set(docelowy.history.map((h) => h.op.type));
    for (const r of [
      'batch',
      'setFurniture',
      'setConstructionPlan',
      'setConstructionStep',
      'setContractor',
      'setJournalEntry',
    ]) {
      expect(rodzaje.has(r as never)).toBe(true);
    }
    const batchBudowy = docelowy.history.find(
      (h) => h.op.type === 'batch' && h.op.ops.some((o) => o.type === 'setConstructionStep'),
    );
    expect(batchBudowy).toBeDefined();
    const { procedures: _p, checklist: _c, construction: _b, ...bezWyborow } = docelowy;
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
    const v15 = { ...projektDemo(), schemaVersion: 15 };
    expect(z15na16(v15)).toEqual({ ...projektDemo(), schemaVersion: 16 });
    expect(z15na16({ schemaVersion: 15, objects: 'zle', history: [null] })).toEqual({
      schemaVersion: 16,
      objects: 'zle',
      history: [null],
    });
  });

  it('plik wersji 16 z kosztorysem dla aplikacji znającej schemat 15 — „nowsza-wersja”', () => {
    const v16 = {
      ...projektDemo(),
      costs: {
        priceSetId: 'ceny-pl',
        region: 'PL',
        prices: {},
        vatRates: {},
        variants: {},
        budget: {},
        items: [],
        expenses: [],
      },
    };
    expect(ProjektSchemat.safeParse(v16).success).toBe(true);
    const w = migruj(v16, MIGRACJE, 15);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('własność: dowolny poprawny projekt v15 → poprawny v16 (E17-01a)', () => {
  // Poprawne projekty v15: wszystkie bieżące wzorce bez `costs` (bez kosztorysu = v15 z innym numerem) z losowym planem budowy (kroki, wykonawcy, wpisy notatnika ze zdjęciami).
  const wzorce = readdirSync(KATALOG)
    .filter((p) => p.endsWith('.planer.json'))
    .map((p) => plik(p))
    .filter((d) => d.schemaVersion === 19 && !('costs' in d))
    .map((d) => ({ ...d, schemaVersion: 15 }) as Record<string, unknown>);

  const dzien = fc
    .integer({ min: 0, max: 3650 })
    .map((n) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10));
  const budowa = fc.option(
    fc.record({
      start: fc.option(dzien, { nil: undefined }),
      wykonawcy: fc.integer({ min: 0, max: 3 }),
      kroki: fc.subarray(['ocena-dzialki', 'ksiega-wieczysta', 'projekt-budowlany', 'fundamenty']),
      status: fc.constantFrom('todo', 'doing', 'done', 'skipped'),
      wpisy: fc.array(
        fc.record({
          date: dzien,
          kind: fc.constantFrom('note', 'decision', 'problem', 'acceptance'),
          zdjecia: fc.integer({ min: 0, max: 12 }),
        }),
        { maxLength: 5 },
      ),
    }),
    { nil: undefined },
  );

  it('migracja 15 → 16 zachowuje poprawność i zmienia tylko numer', () => {
    expect(wzorce.length).toBeGreaterThan(20);
    fc.assert(
      fc.property(fc.constantFrom(...wzorce), budowa, (wzorzec, b) => {
        const dane = structuredClone(wzorzec);
        if (b) {
          const contractors = Array.from({ length: b.wykonawcy }, (_, i) => ({
            id: `wyk-wl-${i}`,
            name: `Wykonawca ${i}`,
          }));
          dane.construction = {
            processId: 'dom-jednorodzinny',
            ...(b.start !== undefined && { start: b.start }),
            steps: Object.fromEntries(
              b.kroki.map((k) => [
                k,
                {
                  status: b.status,
                  ...(contractors[0] && { contractorId: contractors[0].id }),
                },
              ]),
            ),
            contractors,
            journal: b.wpisy.map((w, i) => ({
              id: `wpis-wl-${i}`,
              date: w.date,
              stageId: 'stan-zero',
              kind: w.kind,
              text: `Wpis ${i}`,
              photos: Array.from(
                { length: w.zdjecia },
                (_, j) => `zdj-${String(i * 100 + j).padStart(12, '0')}`,
              ),
            })),
          };
        }
        const w = migruj(dane);
        if (!w.ok) throw new Error(w.blad.komunikat);
        expect(w.wartosc.zastosowane).toEqual([15, 16, 17, 18]);
        expect(w.wartosc.dane).toEqual({ ...dane, schemaVersion: 19 });
        const p = ProjektSchemat.safeParse(w.wartosc.dane);
        expect(p.success ? [] : opiszBledy(p.error)).toEqual([]);
      }),
      { numRuns: 150 },
    );
  });
});
