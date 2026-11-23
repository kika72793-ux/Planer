import { readdirSync, readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import { ProjektSchemat, opiszBledy, type Projekt } from '@/projekt/schemat';
import { MIGRACJE, migruj } from '@/zapis/migracje';

// E21-02a (ADR-049 p. 9, ADR-050 p. 9): migracja 17 → 18 — tylko numer wersji (`checks`, `info`
// i `checkItemId` opcjonalne) oraz granice nowych pól schematu 18.

const KATALOG = new URL('../../wzorcowe/', import.meta.url);
const plik = (nazwa: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(nazwa, KATALOG), 'utf8')) as Record<string, unknown>;

const bledy = (dane: unknown): string[] => {
  const w = ProjektSchemat.safeParse(dane);
  return w.success ? [] : opiszBledy(w.error);
};
const kosztorys = () => ({
  priceSetId: 'ceny-pl',
  region: 'PL',
  prices: {},
  vatRates: {},
  variants: {},
  budget: {},
  items: [],
  expenses: [],
});
const wydatek = (i: number, nad: Record<string, unknown> = {}) => ({
  id: `wyd-${i}`,
  date: '2027-03-02',
  stageId: 'stan-zero',
  kind: 'expense',
  amount: 1000 + i,
  includesVat: true,
  description: `Wydatek ${i}`,
  photos: [],
  ...nad,
});
const zdj = (i: number) => `zdj-${String(i).padStart(12, '0')}`;
const wlasny = (i: number | string, nad: Record<string, unknown> = {}) => ({
  id: `moj-${String(i).padStart(6, '0')}`,
  stageId: 'stan-zero',
  title: `Punkt ${i}`,
  ...nad,
});
const zChecks = (checks: unknown) => ({ ...projektDemo(), checks });
const zStanem = (stan: unknown) => zChecks({ state: { 'punkt-a': stan }, custom: [] });
const zInfo = (info: unknown) => ({ ...projektDemo(), info });

describe('migracja 17 → 18 (E21-02a): listy kontrolne i dane projektu', () => {
  it('plik wzorcowy v17 (baza cen, wydatki ze skanem, plan budowy, lista kontrolna, historia z mergePriceBook i batch) → oczekiwany v18 przeliczony ręcznie', () => {
    const stary = plik('stary-format-v17-ceny.planer.json');
    expect(stary.schemaVersion).toBe(17);
    const w = migruj(stary);
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v17-ceny.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('wzorzec v17: baza cen, wydatek ze skanami, plan budowy i lista; historia ma mergePriceBook i batch i odtwarza projekt', () => {
    const w = migruj(plik('stary-format-v17-ceny.planer.json'));
    if (!w.ok) throw new Error(w.blad.komunikat);
    const docelowy = ProjektSchemat.parse(w.wartosc.dane);
    expect(docelowy.costs?.shops?.length).toBe(3);
    expect(docelowy.costs?.quotes?.length).toBe(3);
    expect(Object.keys(docelowy.costs?.purchases ?? {})).toEqual(['cement']);
    expect(docelowy.costs?.expenses.map((e) => e.photos.length)).toEqual([2, 0]);
    expect(docelowy.checklist).toEqual(['projekt']);
    expect(docelowy.construction).toBeDefined();
    expect(docelowy.checks).toBeUndefined();
    expect(docelowy.info).toBeUndefined();
    const rodzaje = new Set(docelowy.history.map((h) => h.op.type));
    for (const r of ['mergePriceBook', 'setPriceQuote', 'setChecklistStep', 'batch']) {
      expect(rodzaje.has(r as never)).toBe(true);
    }
    const { costs: _k, procedures: _p, checklist: _c, construction: _b, ...reszta } = docelowy;
    const pusty: Projekt = { ...reszta, objects: [], history: [] };
    let stan = nowaHistoria(pusty);
    for (const wpis of docelowy.history) {
      const nastepny = wykonaj(stan, wpis.op, new Date(wpis.time));
      if (!nastepny.ok) throw new Error(nastepny.blad.komunikaty.join('\n'));
      stan = nastepny.wartosc;
    }
    expect(stan.projekt.costs).toEqual(docelowy.costs);
  });

  it('zmienia tylko numer — historię i dziwne dane zostawia bez zmian', () => {
    const m = MIGRACJE[17];
    if (!m) throw new Error('brak migracji 17');
    expect(m({ ...projektDemo(), schemaVersion: 17 })).toEqual({
      ...projektDemo(),
      schemaVersion: 18,
    });
    expect(m({ schemaVersion: 17, objects: 'zle', history: [null] })).toEqual({
      schemaVersion: 18,
      objects: 'zle',
      history: [null],
    });
  });

  it('plik wersji 18 z listami dla aplikacji znającej schemat 17 — „nowsza-wersja”', () => {
    const v18 = zChecks({ state: { 'punkt-a': { status: 'done', on: '2027-03-01' } }, custom: [] });
    expect(bledy(v18)).toEqual([]);
    const w = migruj(v18, MIGRACJE, 17);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('własność: dowolny poprawny projekt v17 → poprawny v18 (E21-02a)', () => {
  const wzorce = readdirSync(KATALOG)
    .filter((p) => p.endsWith('.planer.json'))
    .map((p) => plik(p))
    .filter((d) => d.schemaVersion === 19)
    .map((d) => ({ ...d, schemaVersion: 17 }) as Record<string, unknown>);

  const dzien = fc
    .integer({ min: 0, max: 3650 })
    .map((n) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10));
  const losowe = fc.record({
    kosztorys: fc.boolean(),
    wydatki: fc.integer({ min: 0, max: 4 }),
    krok: fc.subarray(['projekt', 'dzialka', 'fundamenty']),
    dzien,
  });

  it('migracja 17 → 18 zachowuje poprawność i zmienia tylko numer', () => {
    expect(wzorce.length).toBeGreaterThan(20);
    fc.assert(
      fc.property(fc.constantFrom(...wzorce), losowe, (wzorzec, l) => {
        let dane: Record<string, unknown> = { ...wzorzec, checklist: l.krok };
        if (l.kosztorys && !('costs' in dane)) {
          dane = {
            ...dane,
            costs: {
              ...kosztorys(),
              expenses: Array.from({ length: l.wydatki }, (_, i) => wydatek(i, { date: l.dzien })),
            },
          };
        }
        const w = migruj(dane);
        if (!w.ok) throw new Error(w.blad.komunikat);
        expect(w.wartosc.zastosowane).toEqual([17, 18]);
        expect(w.wartosc.dane).toEqual({ ...dane, schemaVersion: 19 });
        expect(bledy(w.wartosc.dane)).toEqual([]);
      }),
      { numRuns: 150 },
    );
  });
});

describe('schemat 18: granice stanu list (E21-02a, ADR-049 p. 9)', () => {
  const stany = (n: number) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`punkt-${i}`, { status: 'done' }]));
  const wlasne = (n: number) => Array.from({ length: n }, (_, i) => wlasny(i));

  it('brak `checks` i pusty kontener `{ state: {}, custom: [] }` są poprawne', () => {
    expect(bledy(projektDemo())).toEqual([]);
    expect(bledy(zChecks({ state: {}, custom: [] }))).toEqual([]);
    expect(bledy(zChecks({ state: {} })).length).toBeGreaterThan(0);
    expect(bledy(zChecks({ custom: [] })).length).toBeGreaterThan(0);
    expect(bledy(zChecks({ state: {}, custom: [], inne: 1 })).length).toBeGreaterThan(0);
  });

  it('1000 stanów tak, 1001 nie', () => {
    expect(bledy(zChecks({ state: stany(1000), custom: [] }))).toEqual([]);
    expect(bledy(zChecks({ state: stany(1001), custom: [] })).join()).toMatch(/Najwyżej 1000/);
  });

  it('500 własnych punktów tak, 501 nie — z przyczyną „Najwyżej 500 własnych punktów”', () => {
    expect(bledy(zChecks({ state: {}, custom: wlasne(500) }))).toEqual([]);
    expect(bledy(zChecks({ state: {}, custom: wlasne(501) })).join()).toMatch(
      /Najwyżej 500 własnych punktów/,
    );
  });

  it('zdjęcia: 12 tak, 13 nie; przed zakryciem 4 tak, 5 nie; powtórzone nie', () => {
    const lista = (n: number) => Array.from({ length: n }, (_, i) => zdj(i));
    expect(bledy(zStanem({ photos: lista(12) }))).toEqual([]);
    expect(bledy(zStanem({ photos: lista(13) })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ coveredPhotos: lista(4) }))).toEqual([]);
    expect(bledy(zStanem({ coveredPhotos: lista(5) })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ photos: [zdj(1), zdj(1)] })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ coveredPhotos: [zdj(1), zdj(1)] })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ photos: ['obce'] })).length).toBeGreaterThan(0);
  });

  it('stan `{}` odrzucony, `on` bez `status` odrzucone, `on` ze statusem tak', () => {
    expect(bledy(zStanem({})).join()).toMatch(/checks\.state\.punkt-a:/);
    expect(bledy(zStanem({ on: '2027-03-01' })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ due: '2027-03-01' }))).toEqual([]);
    expect(bledy(zStanem({ status: 'done', on: '2027-03-01' }))).toEqual([]);
    expect(bledy(zStanem({ status: 'na' }))).toEqual([]);
    expect(bledy(zStanem({ status: 'zrobione' })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ mine: true }))).toEqual([]);
    expect(bledy(zStanem({ logbook: false }))).toEqual([]);
    expect(bledy(zStanem({ mine: 'tak' })).length).toBeGreaterThan(0);
  });

  it('`who`: 80 tak, 81 nie; `notes`: 1000 tak, 1001 nie; puste nie', () => {
    expect(bledy(zStanem({ who: 'a'.repeat(80) }))).toEqual([]);
    expect(bledy(zStanem({ who: 'a'.repeat(81) })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ who: ' ' })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ notes: 'a'.repeat(1000) }))).toEqual([]);
    expect(bledy(zStanem({ notes: 'a'.repeat(1001) })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ notes: '' })).length).toBeGreaterThan(0);
  });

  it('data `due` 2027-02-29 odrzucona, 2028-02-29 tak; `on` też', () => {
    expect(bledy(zStanem({ due: '2027-02-29' })).length).toBeGreaterThan(0);
    expect(bledy(zStanem({ due: '2028-02-29' }))).toEqual([]);
    expect(bledy(zStanem({ status: 'done', on: '2027-02-29' })).length).toBeGreaterThan(0);
  });

  it('klucz stanu: id z danych i punkt własny tak, wielkie litery i spacja nie', () => {
    const z = (klucz: string) => bledy(zChecks({ state: { [klucz]: { mine: true } }, custom: [] }));
    expect(z('stan-zero-odbior')).toEqual([]);
    expect(z('moj-abc123')).toEqual([]);
    expect(z('Stan Zero').length).toBeGreaterThan(0);
  });

  it('punkt własny: `title` 0 i 201 zn. odrzucony, 200 tak; `why` 500 tak, 501 nie', () => {
    const z = (nad: Record<string, unknown>) =>
      bledy(zChecks({ state: {}, custom: [wlasny(1, nad)] }));
    expect(z({ title: '' }).length).toBeGreaterThan(0);
    expect(z({ title: 'a'.repeat(200) })).toEqual([]);
    expect(z({ title: 'a'.repeat(201) }).length).toBeGreaterThan(0);
    expect(z({ why: 'a'.repeat(500) })).toEqual([]);
    expect(z({ why: 'a'.repeat(501) }).length).toBeGreaterThan(0);
    expect(z({ stepId: 'ksiega-wieczysta' })).toEqual([]);
  });

  it('`kind`: task, defect, decision tak; spoza listy nie', () => {
    const z = (kind: string) => bledy(zChecks({ state: {}, custom: [wlasny(1, { kind })] }));
    for (const k of ['task', 'defect', 'decision']) expect(z(k)).toEqual([]);
    expect(z('bug').length).toBeGreaterThan(0);
  });

  it('id punktu własnego: `moj-abc` za krótkie, 6 i 32 znaki tak, 33 nie, wielkie litery nie, bez prefiksu nie', () => {
    const z = (id: string) => bledy(zChecks({ state: {}, custom: [wlasny(1, { id })] }));
    expect(z('moj-abc').length).toBeGreaterThan(0);
    expect(z('moj-abcdef')).toEqual([]);
    expect(z(`moj-${'a'.repeat(32)}`)).toEqual([]);
    expect(z(`moj-${'a'.repeat(33)}`).length).toBeGreaterThan(0);
    expect(z('moj-ABCDEF').length).toBeGreaterThan(0);
    expect(z('abcdefghij').length).toBeGreaterThan(0);
  });

  it('powtórzone id punktu własnego odrzucone', () => {
    expect(bledy(zChecks({ state: {}, custom: [wlasny(1), wlasny(1)] })).join()).toMatch(
      /checks\.custom\[1\]\.id: Powtórzony identyfikator „moj-000001”/,
    );
  });
});

describe('schemat 18: checkItemId w wydatkach i pozycjach własnych (E21-02a)', () => {
  const pozycja = (nad: Record<string, unknown> = {}) => ({
    id: 'poz-1',
    name: 'Pozycja',
    stageId: 'stan-zero',
    unit: 'kpl',
    quantity: 1,
    unitPrice: 100,
    includesVat: true,
    ...nad,
  });
  const zKosztami = (costs: Record<string, unknown>, custom: unknown[] = []) => ({
    ...projektDemo(),
    costs: { ...kosztorys(), ...costs },
    ...(custom.length > 0 ? { checks: { state: {}, custom } } : {}),
  });

  it('id punktu z danych — bez sprawdzania istnienia (wydatek i pozycja)', () => {
    expect(
      bledy(zKosztami({ expenses: [wydatek(1, { checkItemId: 'stan-zero-geodeta' })] })),
    ).toEqual([]);
    expect(bledy(zKosztami({ items: [pozycja({ checkItemId: 'stan-zero-geodeta' })] }))).toEqual(
      [],
    );
  });

  it('`moj-…` bez punktu własnego — błąd schematu; z punktem własnym tak', () => {
    const w = bledy(zKosztami({ expenses: [wydatek(1, { checkItemId: 'moj-xxxxxx' })] }));
    expect(w.join()).toMatch(
      /costs\.expenses\[0\]\.checkItemId: Nie ma punktu własnego „moj-xxxxxx”/,
    );
    const p = bledy(zKosztami({ items: [pozycja({ checkItemId: 'moj-xxxxxx' })] }));
    expect(p.join()).toMatch(/costs\.items\[0\]\.checkItemId: Nie ma punktu własnego/);
    const wlasne = [wlasny('xxxxxx')];
    expect(
      bledy(zKosztami({ expenses: [wydatek(1, { checkItemId: 'moj-xxxxxx' })] }, wlasne)),
    ).toEqual([]);
    expect(bledy(zKosztami({ items: [pozycja({ checkItemId: 'moj-xxxxxx' })] }, wlasne))).toEqual(
      [],
    );
  });

  it('`checkItemId` o złym kształcie odrzucone', () => {
    expect(
      bledy(zKosztami({ expenses: [wydatek(1, { checkItemId: 'Zły Id' })] })).length,
    ).toBeGreaterThan(0);
  });
});

describe('schemat 18: dane projektu `info` (E21-02a, ADR-050 p. 9)', () => {
  it('`info` `{}` odrzucone; jedno pole wystarcza', () => {
    expect(bledy(zInfo({})).join()).toMatch(/^info:/);
    expect(bledy(zInfo({ name: 'Dom' }))).toEqual([]);
    expect(bledy(zInfo({ revision: 'A' }))).toEqual([]);
    expect(bledy(zInfo({ inne: 'x' })).length).toBeGreaterThan(0);
  });

  it('`name`: 0 zn. nie, 1 i 120 tak, 121 nie, same spacje nie', () => {
    expect(bledy(zInfo({ name: '' })).length).toBeGreaterThan(0);
    expect(bledy(zInfo({ name: 'a' }))).toEqual([]);
    expect(bledy(zInfo({ name: 'a'.repeat(120) }))).toEqual([]);
    expect(bledy(zInfo({ name: 'a'.repeat(121) })).length).toBeGreaterThan(0);
    expect(bledy(zInfo({ name: '   ' })).length).toBeGreaterThan(0);
  });

  it('limity: investor 120, author 120, address 200, revision 40', () => {
    for (const [pole, maks] of [
      ['investor', 120],
      ['author', 120],
      ['address', 200],
      ['revision', 40],
    ] as const) {
      expect(bledy(zInfo({ [pole]: 'a'.repeat(maks) }))).toEqual([]);
      expect(bledy(zInfo({ [pole]: 'a'.repeat(maks + 1) })).length).toBeGreaterThan(0);
    }
  });

  it('znak sterujący odrzucony (nowy wiersz, tabulator, NUL, DEL-C1), polskie znaki tak', () => {
    for (const znak of ['\n', '\t', '\u0000', '\u0085']) {
      expect(bledy(zInfo({ name: `a${znak}b` })).length).toBeGreaterThan(0);
      expect(bledy(zInfo({ address: `ul. ${znak}` })).length).toBeGreaterThan(0);
    }
    expect(bledy(zInfo({ name: 'Dom pod Łodzią — wersja 2', author: 'Zażółć gęślą' }))).toEqual([]);
  });

  it('wszystkie pola razem', () => {
    expect(
      bledy(
        zInfo({
          name: 'Dom w Przykładowie',
          investor: 'Jan Przykładowy',
          address: 'ul. Testowa 1, 00-000 Przykładowo',
          author: 'Anna Projektantka',
          revision: 'B',
        }),
      ),
    ).toEqual([]);
  });
});
