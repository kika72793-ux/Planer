import { readdirSync, readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import { ProjektSchemat, opiszBledy, type Projekt } from '@/projekt/schemat';
import { MIGRACJE, migruj } from '@/zapis/migracje';

// E22-02a (ADR-051 p. 2): migracja 18 → 19 — tylko numer wersji (transze, kredyt, zmiany, przerwy,
// rezerwa, protokoły, powtarzanie, okresy i przegrody opcjonalne) oraz granice nowych pól schematu 19.

const KATALOG = new URL('../../wzorcowe/', import.meta.url);
const plik = (nazwa: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(nazwa, KATALOG), 'utf8')) as Record<string, unknown>;

const bledy = (dane: unknown): string[] => {
  const w = ProjektSchemat.safeParse(dane);
  return w.success ? [] : opiszBledy(w.error);
};
const ok = (dane: unknown) => expect(bledy(dane)).toEqual([]);
const zle = (dane: unknown) => expect(bledy(dane).length).toBeGreaterThan(0);

const MAKS_BEZPIECZNA = Number.MAX_SAFE_INTEGER;
const kosztorys = (nad: Record<string, unknown> = {}) => ({
  priceSetId: 'ceny-pl',
  region: 'PL',
  prices: {},
  vatRates: {},
  variants: {},
  budget: {},
  items: [],
  expenses: [],
  ...nad,
});
const zKosztorysem = (nad: Record<string, unknown>) => ({
  ...projektDemo(),
  costs: kosztorys(nad),
});
const budowa = (nad: Record<string, unknown> = {}) => ({
  processId: 'dom-jednorodzinny',
  steps: {},
  contractors: [],
  journal: [],
  ...nad,
});
const zBudowa = (nad: Record<string, unknown>) => ({ ...projektDemo(), construction: budowa(nad) });
const zStanem = (stan: unknown) => ({
  ...projektDemo(),
  checks: { state: { 'punkt-a': stan }, custom: [] },
});
const zEnergia = (energy: unknown) => ({ ...projektDemo(), energy });

const id = (prefiks: string, i: number) => `${prefiks}-${i}`;
const zdj = (i: number) => `zdj-${String(i).padStart(12, '0')}`;
const idy = (prefiks: string, n: number) => Array.from({ length: n }, (_, i) => id(prefiks, i));

const transza = (nad: Record<string, unknown> = {}, i = 0) => ({
  id: id('tr', i),
  name: `Transza ${i}`,
  stages: ['stan-zero'],
  amount: 1_000_000,
  ...nad,
});
const zmiana = (nad: Record<string, unknown> = {}, i = 0) => ({
  id: id('zm', i),
  date: '2027-03-02',
  kind: 'annex',
  title: `Aneks ${i}`,
  delta: 150_000,
  status: 'proposed',
  ...nad,
});
const protokol = (i: number, nad: Record<string, unknown> = {}) => ({
  id: id('pro', i),
  kind: 'woda',
  on: '2027-05-10',
  values: { cisnienie: 600 },
  result: 'pass',
  ...nad,
});
const warstwa = (nad: Record<string, unknown> = {}) => ({
  name: 'Styropian',
  thickness: 150,
  lambda: 38,
  ...nad,
});
const sciana = (i = 0, nad: Record<string, unknown> = {}) => ({
  id: id('prz', i),
  kind: 'wall',
  name: `Ściana ${i}`,
  layers: [warstwa()],
  ...nad,
});

describe('migracja 18 → 19 (E22-02a): budowa dla profesjonalisty', () => {
  it('wzorzec v18 (listy: checks z custom, info, wydatki z checkItemId, historia z setCheckState i batch) → oczekiwany v19 przeliczony ręcznie', () => {
    const stary = plik('stary-format-v18-listy.planer.json');
    expect(stary.schemaVersion).toBe(18);
    const w = migruj(stary);
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v18-listy.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('wzorzec v18: checks z punktami własnymi, info, checkItemId; historia ma setCheckState i batch i odtwarza stan list', () => {
    const w = migruj(plik('stary-format-v18-listy.planer.json'));
    if (!w.ok) throw new Error(w.blad.komunikat);
    const docelowy = ProjektSchemat.parse(w.wartosc.dane);
    expect(docelowy.checks?.custom.length).toBeGreaterThan(0);
    expect(Object.keys(docelowy.checks?.state ?? {}).length).toBeGreaterThan(0);
    expect(docelowy.info).toBeDefined();
    expect(docelowy.costs?.expenses.some((e) => e.checkItemId?.startsWith('moj-'))).toBe(true);
    expect(docelowy.costs?.tranches).toBeUndefined();
    expect(docelowy.energy).toBeUndefined();
    const rodzaje = new Set(docelowy.history.map((h) => h.op.type));
    expect(rodzaje.has('setCheckState')).toBe(true);
    expect(rodzaje.has('batch')).toBe(true);
    const {
      checks: _c,
      info: _i,
      costs: _k,
      construction: _b,
      procedures: _p,
      checklist: _l,
      ...reszta
    } = docelowy;
    const pusty: Projekt = { ...reszta, objects: [], history: [] };
    let stan = nowaHistoria(pusty);
    for (const wpis of docelowy.history) {
      const nastepny = wykonaj(stan, wpis.op, new Date(wpis.time));
      if (!nastepny.ok) throw new Error(nastepny.blad.komunikaty.join('\n'));
      stan = nastepny.wartosc;
    }
    expect(stan.projekt.checks).toEqual(docelowy.checks);
    expect(stan.projekt.info).toEqual(docelowy.info);
  });

  it('zmienia tylko numer wersji — historię i dziwne dane zostawia bez zmian', () => {
    const m = MIGRACJE[18];
    if (!m) throw new Error('brak migracji 18');
    expect(m({ ...projektDemo(), schemaVersion: 18 })).toEqual(projektDemo());
    expect(m({ schemaVersion: 18, objects: 'zle', history: [null] })).toEqual({
      schemaVersion: 19,
      objects: 'zle',
      history: [null],
    });
  });

  it('plik wersji 19 dla aplikacji znającej schemat 18 — „nowsza-wersja”', () => {
    const w = migruj(projektDemo(), MIGRACJE, 18);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('własność: dowolny poprawny projekt v18 → poprawny v19 (E22-02a)', () => {
  const wzorce = readdirSync(KATALOG)
    .filter((p) => p.endsWith('.planer.json'))
    .map((p) => plik(p))
    .filter((d) => d.schemaVersion === 19)
    .map((d) => ({ ...d, schemaVersion: 18 }) as Record<string, unknown>);

  const dzien = fc
    .integer({ min: 0, max: 3650 })
    .map((n) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10));
  const losowe = fc.record({
    kosztorys: fc.boolean(),
    stany: fc.integer({ min: 0, max: 4 }),
    dzien,
  });

  it('migracja 18 → 19 zachowuje poprawność i zmienia tylko numer', () => {
    expect(wzorce.length).toBeGreaterThan(20);
    fc.assert(
      fc.property(fc.constantFrom(...wzorce), losowe, (wzorzec, l) => {
        let dane: Record<string, unknown> = { ...wzorzec };
        if (l.kosztorys && !('costs' in dane)) dane = { ...dane, costs: kosztorys() };
        if (l.stany > 0 && !('checks' in dane)) {
          const state = Object.fromEntries(
            Array.from({ length: l.stany }, (_, i) => [
              `punkt-${i}`,
              { status: 'done', on: l.dzien },
            ]),
          );
          dane = { ...dane, checks: { state, custom: [] } };
        }
        const w = migruj(dane);
        if (!w.ok) throw new Error(w.blad.komunikat);
        expect(w.wartosc.zastosowane).toEqual([18]);
        expect(w.wartosc.dane).toEqual({ ...dane, schemaVersion: 19 });
        expect(bledy(w.wartosc.dane)).toEqual([]);
      }),
      { numRuns: 150 },
    );
  });
});

describe('schemat 19: transze (E22-02a, ADR-051 p. 2)', () => {
  const z = (tranches: unknown) => zKosztorysem({ tranches });

  it('0 transz (pusta lista) i 50 tak, 51 nie', () => {
    ok(z([]));
    ok(z(Array.from({ length: 50 }, (_, i) => transza({}, i))));
    zle(z(Array.from({ length: 51 }, (_, i) => transza({}, i))));
  });

  it('powtórzone id transzy odrzucone', () => {
    expect(bledy(z([transza({}, 1), transza({}, 1)])).join()).toMatch(
      /costs\.tranches: Powtórzony identyfikator/,
    );
  });

  it('`stages`: 0 nie, 1 i 20 tak, 21 nie, powtórzony etap nie', () => {
    zle(z([transza({ stages: [] })]));
    ok(z([transza({ stages: idy('e', 1) })]));
    ok(z([transza({ stages: idy('e', 20) })]));
    zle(z([transza({ stages: idy('e', 21) })]));
    zle(z([transza({ stages: ['a', 'a'] })]));
  });

  it('`amount`: 0 i ułamek nie, 1 i 10¹¹ gr tak, ponad nie', () => {
    zle(z([transza({ amount: 0 })]));
    zle(z([transza({ amount: 1.5 })]));
    ok(z([transza({ amount: 1 })]));
    ok(z([transza({ amount: 100_000_000_000 })]));
    zle(z([transza({ amount: 100_000_000_001 })]));
  });

  it('`paidOn` bez `planOn` dozwolone; daty tylko poprawne', () => {
    ok(z([transza({ paidOn: '2027-06-01' })]));
    ok(z([transza({ planOn: '2027-06-01' })]));
    zle(z([transza({ planOn: '2027-13-01' })]));
    zle(z([transza({ paidOn: '2027-6-1' })]));
  });

  it('`name`: 0 nie, 1 i 120 tak, 121 nie, znak sterujący nie; `notes` do 500, nowy wiersz tak (notatki bez reguły znaków)', () => {
    zle(z([transza({ name: '' })]));
    ok(z([transza({ name: 'a'.repeat(120) })]));
    zle(z([transza({ name: 'a'.repeat(121) })]));
    zle(z([transza({ name: 'a\nb' })]));
    zle(z([transza({ name: 'a\u0000b' })]));
    ok(z([transza({ notes: 'a'.repeat(500) })]));
    zle(z([transza({ notes: 'a'.repeat(501) })]));
    ok(z([transza({ notes: 'wiersz 1\nwiersz 2' })]));
  });

  it('`required`: liczby 0, 50 tak, 51 i ułamek nie; punkty ≤ 50 bez powtórzeń', () => {
    ok(z([transza({ required: { invoices: 0, photos: 50, journal: 1 } })]));
    zle(z([transza({ required: { invoices: 51 } })]));
    zle(z([transza({ required: { photos: -1 } })]));
    zle(z([transza({ required: { journal: 1.5 } })]));
    ok(z([transza({ required: { checks: idy('p', 50) } })]));
    zle(z([transza({ required: { checks: idy('p', 51) } })]));
    zle(z([transza({ required: { checks: ['p', 'p'] } })]));
    zle(z([transza({ required: { dowolne: 1 } })]));
  });

  it('dowody: 50 tak, 51 nie — każdego rodzaju; powtórzony dowód nie; pusty `evidence` nie', () => {
    const dowody = {
      expenses: (n: number) => idy('wyd', n),
      photos: (n: number) => Array.from({ length: n }, (_, i) => zdj(i)),
      checks: (n: number) => idy('pkt', n),
      journal: (n: number) => idy('wpis', n),
    };
    for (const [rodzaj, fabryka] of Object.entries(dowody)) {
      ok(z([transza({ evidence: { [rodzaj]: fabryka(50) } })]));
      zle(z([transza({ evidence: { [rodzaj]: fabryka(51) } })]));
      const [pierwszy] = fabryka(1);
      zle(z([transza({ evidence: { [rodzaj]: [pierwszy, pierwszy] } })]));
      zle(z([transza({ evidence: { [rodzaj]: [] } })]));
    }
    zle(z([transza({ evidence: {} })]));
    zle(z([transza({ evidence: { inne: ['x'] } })]));
  });

  it('dowody bez sprawdzania istnienia (ADR-051 p. 4): nieistniejące wydatki, zdjęcia i punkty przechodzą', () => {
    ok(
      z([
        transza({
          stages: ['nieznany-etap'],
          required: { checks: ['nie-ma-takiego'] },
          evidence: { expenses: ['wydatek-usuniety'], journal: ['wpis-usuniety'] },
        }),
      ]),
    );
  });

  it('`loan`: `installment` 0 nie, 1 tak; `notes` do 200', () => {
    ok(zKosztorysem({ loan: { installment: 1 } }));
    zle(zKosztorysem({ loan: { installment: 0 } }));
    zle(zKosztorysem({ loan: { installment: 10.5 } }));
    ok(zKosztorysem({ loan: { installment: 250_000, notes: 'a'.repeat(200) } }));
    zle(zKosztorysem({ loan: { installment: 250_000, notes: 'a'.repeat(201) } }));
    zle(zKosztorysem({ loan: { installment: 250_000, oprocentowanie: 7 } }));
  });
});

describe('schemat 19: zmiany zakresu (E22-02a)', () => {
  const z = (changes: unknown) => zKosztorysem({ changes });

  it('200 zmian tak, 201 nie; powtórzone id nie', () => {
    ok(z(Array.from({ length: 200 }, (_, i) => zmiana({}, i))));
    zle(z(Array.from({ length: 201 }, (_, i) => zmiana({}, i))));
    expect(bledy(z([zmiana({}, 1), zmiana({}, 1)])).join()).toMatch(
      /costs\.changes: Powtórzony identyfikator/,
    );
  });

  it('`delta`: 0 i ułamek nie, ±1 tak, ±(2⁵³−1) tak, poza nie', () => {
    zle(z([zmiana({ delta: 0 })]));
    zle(z([zmiana({ delta: 0.5 })]));
    ok(z([zmiana({ delta: 1 })]));
    ok(z([zmiana({ delta: -1 })]));
    ok(z([zmiana({ delta: MAKS_BEZPIECZNA })]));
    ok(z([zmiana({ delta: -MAKS_BEZPIECZNA })]));
    zle(z([zmiana({ delta: MAKS_BEZPIECZNA + 1 })]));
    zle(z([zmiana({ delta: -MAKS_BEZPIECZNA - 1 })]));
  });

  it('`status` i `kind` tylko z listy', () => {
    for (const status of ['proposed', 'accepted', 'rejected']) ok(z([zmiana({ status })]));
    zle(z([zmiana({ status: 'pending' })]));
    for (const kind of ['annex', 'scope']) ok(z([zmiana({ kind })]));
    zle(z([zmiana({ kind: 'inne' })]));
  });

  it('`title` 1…200 bez znaków sterujących; `notes` do 1000; `photos` do 4 bez powtórzeń', () => {
    zle(z([zmiana({ title: '' })]));
    ok(z([zmiana({ title: 'a'.repeat(200) })]));
    zle(z([zmiana({ title: 'a'.repeat(201) })]));
    zle(z([zmiana({ title: 'a\tb' })]));
    ok(z([zmiana({ notes: 'a'.repeat(1000) })]));
    zle(z([zmiana({ notes: 'a'.repeat(1001) })]));
    ok(z([zmiana({ photos: [0, 1, 2, 3].map(zdj) })]));
    zle(z([zmiana({ photos: [0, 1, 2, 3, 4].map(zdj) })]));
    zle(z([zmiana({ photos: [zdj(1), zdj(1)] })]));
    zle(z([zmiana({ photos: ['nie-zdjecie'] })]));
  });

  it('`stageId` i `contractorId` bez sprawdzania istnienia, ale poprawnym formatem id', () => {
    ok(z([zmiana({ stageId: 'brak-etapu', contractorId: 'brak-wykonawcy' })]));
    zle(z([zmiana({ stageId: 'Zły Id' })]));
  });

  it('data tylko poprawna', () => {
    zle(z([zmiana({ date: '2027-02-30' })]));
    zle(z([zmiana({ date: undefined })]));
  });
});

describe('schemat 19: przerwy i rezerwa pogodowa (E22-02a)', () => {
  const przerwa = (nad: Record<string, unknown> = {}) => ({ days: 7, ...nad });
  const z = (gaps: unknown) => zBudowa({ gaps });

  it('`days`: 0, 365 tak; −1, 366, ułamek nie', () => {
    ok(z({ 'bet-do-scian': przerwa({ days: 0 }) }));
    ok(z({ 'bet-do-scian': przerwa({ days: 365 }) }));
    zle(z({ 'bet-do-scian': przerwa({ days: 366 }) }));
    zle(z({ 'bet-do-scian': przerwa({ days: -1 }) }));
    zle(z({ 'bet-do-scian': przerwa({ days: 1.5 }) }));
    zle(z({ 'bet-do-scian': {} }));
  });

  it('200 przerw tak, 201 nie; klucz tylko jako id', () => {
    const wiele = (n: number) => Object.fromEntries(idy('p', n).map((k) => [k, przerwa()]));
    ok(z(wiele(200)));
    zle(z(wiele(201)));
    zle(z({ 'Zły Klucz': przerwa() }));
  });

  it('klucze przerw bez sprawdzania istnienia w danych (ADR-051 p. 4)', () => {
    ok(z({ 'nie-ma-w-danych': przerwa() }));
  });

  it('`sheet`: https tak, http nie, bez schematu nie, białe znaki nie; `note` do 200; url do 500', () => {
    const s = (sheet: unknown) => z({ a: przerwa({ sheet }) });
    ok(s({ url: 'https://producent.example/karta.pdf' }));
    ok(s({ url: 'https://producent.example/karta.pdf', note: 'a'.repeat(200) }));
    zle(s({ url: 'http://producent.example/karta.pdf' }));
    zle(s({ url: 'producent.example/karta.pdf' }));
    zle(s({ url: 'https://producent.example/ka rta' }));
    zle(s({ url: 'https://producent.example/\u0000' }));
    zle(s({ url: 'javascript:alert(1)' }));
    zle(s({ url: 'https://' }));
    zle(s({ url: 'https://p.example/karta.pdf', note: 'a'.repeat(201) }));
    ok(s({ url: `https://p.example/${'a'.repeat(500 - 'https://p.example/'.length)}` }));
    zle(s({ url: `https://p.example/${'a'.repeat(501 - 'https://p.example/'.length)}` }));
  });

  it('`weatherReserve`: 0 nie, 1 i 365 tak, 366 nie, ułamek nie', () => {
    zle(zBudowa({ weatherReserve: 0 }));
    ok(zBudowa({ weatherReserve: 1 }));
    ok(zBudowa({ weatherReserve: 365 }));
    zle(zBudowa({ weatherReserve: 366 }));
    zle(zBudowa({ weatherReserve: 1.5 }));
  });
});

describe('schemat 19: protokoły, powtarzanie i okresy punktów list (E22-02a)', () => {
  it('10 protokołów punktu tak, 11 nie', () => {
    ok(zStanem({ protocols: Array.from({ length: 10 }, (_, i) => protokol(i)) }));
    zle(zStanem({ protocols: Array.from({ length: 11 }, (_, i) => protokol(i)) }));
    zle(zStanem({ protocols: [] }));
  });

  it('500 protokołów w projekcie tak, 501 nie; powtórzone id nie', () => {
    const stany = (n: number) =>
      Object.fromEntries(
        Array.from({ length: Math.ceil(n / 10) }, (_, k) => [
          `punkt-${k}`,
          {
            protocols: Array.from({ length: Math.min(10, n - k * 10) }, (_, i) =>
              protokol(k * 10 + i),
            ),
          },
        ]),
      );
    const wProjekcie = (n: number) => ({
      ...projektDemo(),
      checks: { state: stany(n), custom: [] },
    });
    ok(wProjekcie(500));
    expect(bledy(wProjekcie(501)).join()).toMatch(/Najwyżej 500 protokołów/);
    expect(bledy(zStanem({ protocols: [protokol(1), protokol(1)] })).join()).toMatch(
      /Najwyżej 500 protokołów o różnych id/,
    );
    // To samo id w dwóch punktach też odrzucone (id unikalne w projekcie).
    zle({
      ...projektDemo(),
      checks: {
        state: { a: { protocols: [protokol(1)] }, b: { protocols: [protokol(1)] } },
        custom: [],
      },
    });
  });

  it('wartości: 30 tak, 31 nie; ułamek nie; ±10⁹ tak, poza nie', () => {
    const wartosci = (n: number) => Object.fromEntries(idy('pole', n).map((k, i) => [k, i]));
    const p = (values: unknown) => zStanem({ protocols: [protokol(1, { values })] });
    ok(p(wartosci(30)));
    zle(p(wartosci(31)));
    ok(p({}));
    zle(p({ cisnienie: 600.5 }));
    ok(p({ a: 1_000_000_000, b: -1_000_000_000 }));
    zle(p({ a: 1_000_000_001 }));
    zle(p({ a: -1_000_000_001 }));
    zle(p({ 'Zły Klucz': 1 }));
  });

  it('`result` pass i fail tak, spoza listy nie; `signedBy` do 120 bez znaków sterujących; `notes` do 500', () => {
    const p = (nad: Record<string, unknown>) => zStanem({ protocols: [protokol(1, nad)] });
    ok(p({ result: 'pass' }));
    ok(p({ result: 'fail' }));
    zle(p({ result: 'ok' }));
    zle(p({ result: undefined }));
    ok(p({ signedBy: 'a'.repeat(120) }));
    zle(p({ signedBy: 'a'.repeat(121) }));
    zle(p({ signedBy: 'a\nb' }));
    ok(p({ notes: 'a'.repeat(500) }));
    zle(p({ notes: 'a'.repeat(501) }));
    zle(p({ on: '2027-02-30' }));
    ok(p({ kind: 'nieznany-rodzaj' }));
  });

  it('`repeat.everyMonths`: 0 nie, 1 i 120 tak, 121 nie, ułamek nie', () => {
    const r = (everyMonths: number) => zStanem({ repeat: { from: '2027-01-31', everyMonths } });
    zle(r(0));
    ok(r(1));
    ok(r(120));
    zle(r(121));
    zle(r(1.5));
    zle(zStanem({ repeat: { everyMonths: 12 } }));
  });

  it('`period.months`: 0 nie, 1 i 600 tak, 601 nie; bez `months` tak', () => {
    const o = (months: number) => zStanem({ period: { from: '2027-01-31', months } });
    zle(o(0));
    ok(o(1));
    ok(o(600));
    zle(o(601));
    zle(o(2.5));
    ok(zStanem({ period: { from: '2027-01-31' } }));
    zle(zStanem({ period: { months: 12 } }));
  });

  it('`repeat` i `period` bez `status` tak; `on` nadal tylko przy `status`', () => {
    ok(zStanem({ repeat: { from: '2027-01-31', everyMonths: 12 } }));
    ok(zStanem({ status: 'done', on: '2027-01-31', period: { from: '2027-01-31' } }));
    zle(zStanem({ on: '2027-01-31', period: { from: '2027-01-31' } }));
  });
});

describe('schemat 19: przegrody energetyczne (E22-02a)', () => {
  const z = (partitions: unknown) => zEnergia({ partitions });
  const okno = (nad: Record<string, unknown> = {}) => ({
    id: 'okno-1',
    kind: 'window',
    name: 'Okno',
    uValue: 900,
    ...nad,
  });

  it('pusta `energy` i pusta lista nie; 1 i 20 przegród tak, 21 nie', () => {
    zle(zEnergia({}));
    zle(z([]));
    ok(z([sciana(0)]));
    ok(z(Array.from({ length: 20 }, (_, i) => sciana(i))));
    zle(z(Array.from({ length: 21 }, (_, i) => sciana(i))));
    expect(bledy(z([sciana(1), sciana(1)])).join()).toMatch(
      /energy\.partitions: Powtórzony identyfikator/,
    );
  });

  it('warstwy: 1 i 12 tak, 0 i 13 nie', () => {
    ok(z([sciana(0, { layers: Array.from({ length: 12 }, () => warstwa()) })]));
    zle(z([sciana(0, { layers: Array.from({ length: 13 }, () => warstwa()) })]));
    zle(z([sciana(0, { layers: [] })]));
  });

  it('`thickness`: 0 nie, 1 i 2000 tak, 2001 nie, ułamek nie', () => {
    const t = (thickness: number) => z([sciana(0, { layers: [warstwa({ thickness })] })]);
    zle(t(0));
    ok(t(1));
    ok(t(2000));
    zle(t(2001));
    zle(t(10.5));
  });

  it('`lambda`: 0 nie, 1 i 5000 tak, 5001 nie, ułamek nie', () => {
    const l = (lambda: number) => z([sciana(0, { layers: [warstwa({ lambda })] })]);
    zle(l(0));
    ok(l(1));
    ok(l(5000));
    zle(l(5001));
    zle(l(0.038));
  });

  it('warstwa: `source` https, nazwa 1…80 bez znaków sterujących', () => {
    const w = (nad: Record<string, unknown>) => z([sciana(0, { layers: [warstwa(nad)] })]);
    ok(w({ source: { url: 'https://producent.example/deklaracja', note: 'DWU 2026' } }));
    zle(w({ source: { url: 'http://producent.example/deklaracja' } }));
    zle(w({ name: '' }));
    ok(w({ name: 'a'.repeat(80) }));
    zle(w({ name: 'a'.repeat(81) }));
    zle(w({ name: 'a\u0007b' }));
  });

  it('przegroda: `name` 1…80 bez znaków sterujących; `rs` 1…100 000; `kind` z listy', () => {
    zle(z([sciana(0, { name: '' })]));
    ok(z([sciana(0, { name: 'a'.repeat(80) })]));
    zle(z([sciana(0, { name: 'a'.repeat(81) })]));
    zle(z([sciana(0, { name: 'Ściana\nzewnętrzna' })]));
    zle(z([sciana(0, { rs: 0 })]));
    ok(z([sciana(0, { rs: 1 })]));
    ok(z([sciana(0, { rs: 100_000 })]));
    zle(z([sciana(0, { rs: 100_001 })]));
    for (const kind of ['wall', 'roof', 'floor-ground', 'ceiling-unheated'])
      ok(z([sciana(0, { kind })]));
    zle(z([sciana(0, { kind: 'floor' })]));
    ok(z([sciana(0, { objectId: 'dom-niezaleznie-czy-jest' })]));
  });

  it('przegroda bez warstw (poza oknem i drzwiami) odrzucona; `uValue` w ścianie odrzucone', () => {
    zle(z([sciana(0, { layers: undefined })]));
    zle(z([sciana(0, { uValue: 300 })]));
  });

  it('okno i drzwi: `uValue` 1…10 000 wymagane, warstwy zabronione', () => {
    ok(z([okno()]));
    ok(z([okno({ kind: 'door', id: 'drzwi-1' })]));
    zle(z([okno({ uValue: undefined })]));
    zle(z([okno({ uValue: 0 })]));
    ok(z([okno({ uValue: 1 })]));
    ok(z([okno({ uValue: 10_000 })]));
    zle(z([okno({ uValue: 10_001 })]));
    zle(z([okno({ uValue: 0.9 })]));
    zle(z([okno({ layers: [warstwa()] })]));
    zle(z([okno({ uValue: undefined, layers: [warstwa()] })]));
  });
});

describe('schemat 19: kontenery niezależne (E22-02a)', () => {
  it('wszystkie nowe pola razem w jednym projekcie', () => {
    ok({
      ...projektDemo(),
      costs: kosztorys({
        tranches: [transza({ evidence: { expenses: ['w-1'] }, required: { invoices: 2 } })],
        loan: { installment: 300_000 },
        changes: [zmiana()],
      }),
      construction: budowa({ gaps: { a: { days: 3 } }, weatherReserve: 10 }),
      checks: {
        state: {
          'punkt-a': {
            protocols: [protokol(1)],
            repeat: { from: '2027-01-01', everyMonths: 12 },
            period: { from: '2027-01-01', months: 60 },
          },
        },
        custom: [],
      },
      energy: {
        partitions: [sciana(0), sciana(1, { kind: 'window', layers: undefined, uValue: 800 })],
      },
    });
  });

  it('transze bez kosztorysu i przerwy bez planu budowy są poza schematem (pola nieznane)', () => {
    zle({ ...projektDemo(), tranches: [] });
    zle({ ...projektDemo(), gaps: {} });
    zle({ ...projektDemo(), construction: budowa(), weatherReserve: 3 });
  });
});
