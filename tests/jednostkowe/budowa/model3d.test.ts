import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import surowyModel from '@dane/budowa/model-3d.json';
import surowyProces from '@dane/budowa/proces.json';
import { bledyModelu, schematModelu3d, wczytajModel3d, type Model3d } from '@/budowa/model3d';
import { harmonogram } from '@/budowa/harmonogram';
import { widokBudowyNaDzien } from '@/budowa/model3dWCzasie';
import { schematProcesu, wszystkieKroki, type Proces } from '@/budowa/proces';
import { dodajDni } from '@/budowa/daty';
import { KATEGORIA } from '@/projekt/obiekty';
import type { Projekt } from '@/projekt/schemat';
import type { NazwaCzesci } from '@/scena3d/siatka';
import { wczytajTekst } from '@/zapis/plik';

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const projekt = (() => {
  const w = wczytajTekst(readFileSync(KATALOG + 'budowa-plan.planer.json', 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
})();
const oczekiwane = JSON.parse(readFileSync(KATALOG + 'budowa-plan.oczekiwane.json', 'utf8')) as {
  widokiBudowy: { dni: ({ dzien: string } & Record<string, unknown>)[] };
};
const proces: Proces = schematProcesu.parse(surowyProces);
const model: Model3d = schematModelu3d.parse(surowyModel);

/** Wyczerpująca lista `NazwaCzesci` — kompilator wymusza aktualność (nowa część = błąd typów). */
const CZESCI_SCENY: Record<NazwaCzesci, true> = {
  fundamenty: true,
  sciany: true,
  szyby: true,
  dach: true,
  'okna-dachowe': true,
  slupy: true,
  przesla: true,
  bramy: true,
  nawierzchnia: true,
  pokrywa: true,
  wlazy: true,
  krag: true,
  pien: true,
  korona: true,
  samochod: true,
  stropy: true,
  schody: true,
  skrzydla: true,
  szczegoly: true,
  posadzki: true,
  sufity: true,
  okladziny: true,
  meble: true,
};

const widok = (dzien: string, tryb: 'plan' | 'faktyczny' = 'plan', p: Projekt = projekt) =>
  widokBudowyNaDzien(proces, model, p, dzien, tryb);

describe('model 3D: dane', () => {
  it('kroki istnieją w procesie, są unikalne; model spójny z procesem', () => {
    expect(bledyModelu(model, proces)).toEqual([]);
    expect(model.kroki.length).toBeGreaterThan(5);
  });

  it('nazwy części ⊂ NazwaCzesci sceny (+ nowe części E16-03b)', () => {
    const dozwolone = new Set(Object.keys(CZESCI_SCENY));
    for (const k of model.kroki) for (const c of k.czesci) expect(dozwolone.has(c), c).toBe(true);
  });

  it('każdy typ obiektu przypisany dokładnie raz (do kroku albo „razem z domem”)', () => {
    const typy = Object.keys(KATEGORIA).sort();
    const przypisane = [...Object.keys(model.obiekty), ...model.razemZDomem].sort();
    expect(przypisane).toEqual(typy);
  });

  it('fundament: liczby całkowite w mm, oznaczony jako niezweryfikowany „typowo”', () => {
    expect(Number.isInteger(model.fundament.odsadzkaMm)).toBe(true);
    expect(Number.isInteger(model.fundament.wysokoscNadTerenemMm)).toBe(true);
    expect(model.fundament.zweryfikowane).toBe(false);
    expect(model.fundament.opis).toContain('typowo');
  });

  it('wczytajModel3d: poprawne dane, moduł z default, błędy źródła/schematu/spójności', async () => {
    expect((await wczytajModel3d(async () => surowyModel, proces)).ok).toBe(true);
    expect((await wczytajModel3d(async () => ({ default: surowyModel }), proces)).ok).toBe(true);
    const a = await wczytajModel3d(async () => {
      throw new Error('x');
    }, proces);
    expect(a.ok).toBe(false);
    expect((await wczytajModel3d(async () => ({ id: 1 }), proces)).ok).toBe(false);
    expect((await wczytajModel3d(async () => null, proces)).ok).toBe(false);
    const zly = structuredClone(model);
    zly.kroki.push({ krok: 'lawy-fundamentowe', czesci: [] }, { krok: 'nie-ma', czesci: [] });
    zly.obiekty['house'] = 'nie-ma-2';
    zly.proces = 'inny';
    const b = await wczytajModel3d(async () => zly, proces);
    expect(!b.ok && b.blad.join('\n')).toMatch(
      /innego procesu[\s\S]*Powtórzony[\s\S]*Nieznany krok[\s\S]*nieznany krok[\s\S]*dwukrotnie/,
    );
  });
});

describe('widok budowy: tabela 8 dni wzorca budowa-plan (ręczny .oczekiwane.json)', () => {
  it.each(oczekiwane.widokiBudowy.dni.map((d) => [d.dzien, d] as const))('%s', (dzien, d) => {
    const { opis: _o, dzien: _d, ...reszta } = d;
    expect(widok(dzien)).toEqual(reszta);
  });
});

describe('widok budowy: przypadki', () => {
  it('dom bez planu budowy albo zła data → null (pełny dom)', () => {
    const bez: Projekt = { ...projekt };
    delete bez.construction;
    expect(widok('2029-03-10', 'plan', bez)).toBeNull();
    expect(widok('2029-02-30')).toBeNull();
  });

  it('plan bez daty startu: brak części, ale widok istnieje', () => {
    const p: Projekt = {
      ...projekt,
      construction: { ...(projekt.construction as NonNullable<Projekt['construction']>) },
    };
    delete (p.construction as { start?: string }).start;
    expect(widok('2029-03-10', 'plan', p)?.czesci).toEqual([]);
  });

  it('tryb faktyczny: zrobione z end ≤ dzień, w trakcie z start ≤ dzień', () => {
    const p: Projekt = {
      ...projekt,
      construction: {
        processId: 'dom-jednorodzinny',
        start: '2027-03-01',
        contractors: [],
        journal: [],
        steps: {
          'lawy-fundamentowe': { status: 'done', start: '2027-05-01', end: '2027-05-10' },
          'mury-parteru': { status: 'doing', start: '2027-05-11' },
          'strop-nad-parterem': { status: 'done' },
          'mury-pietra': { status: 'doing' },
          'pokrycie-dachu': { status: 'skipped' },
          'montaz-okien': { status: 'done', start: '2027-06-01', end: '2027-07-01' },
          'tynk-elewacyjny': { status: 'doing', start: '2027-09-01' },
        },
      },
    };
    expect(widok('2027-05-09', 'faktyczny', p)?.czesci).toEqual(['stropy']);
    const w = widok('2027-05-26', 'faktyczny', p);
    // mury parteru w toku: 15 dni z 45 (czas planu wg harmonogramu) → ⌈15/45⌉ = 1 kondygnacja
    expect(w).toMatchObject({ kondygnacjeMurow: 1, kondygnacjeStropow: 1 });
    expect(w?.czesci).toEqual(['fundamenty', 'sciany', 'stropy']);
    const koniec = widok('2027-07-01', 'faktyczny', p);
    expect(koniec?.czesci).toContain('szyby');
    expect(koniec?.czesci).not.toContain('dach');
    // krok zrobiony w trakcie (start ≤ dzień < end): jeszcze nie gotowy
    expect(widok('2027-06-15', 'faktyczny', p)?.czesci).not.toContain('szyby');
    // „done” z start po dniu — jeszcze nie ma
    expect(widok('2027-05-31', 'faktyczny', p)?.czesci).not.toContain('szyby');
    // doing bez daty startu — nie liczy się; wygląd elewacji dopiero po zakończeniu
    expect(widok('2027-12-31', 'faktyczny', p)?.wyglad.elewacja).toBe('surowa');
  });

  it('przyrost kondygnacjami: kroki zerowej długości i dom jednokondygnacyjny', () => {
    const jedna = structuredClone(projekt);
    const dom = jedna.objects.find((o) => o.type === 'house');
    if (dom?.type !== 'house') throw new Error('brak domu');
    dom.floors = [dom.floors?.[0] as NonNullable<typeof dom.floors>[number]];
    const w = widok('2030-02-06', 'plan', jedna);
    expect(w).toMatchObject({ kondygnacjeMurow: 1, kondygnacjeStropow: 1 });
    // faktyczny: czas planu 0 dni → od razu gotowy
    const zero: Projekt = {
      ...projekt,
      construction: {
        processId: 'dom-jednorodzinny',
        contractors: [],
        journal: [],
        steps: {
          'mury-parteru': {
            status: 'doing',
            start: '2027-01-01',
            planStart: '2027-01-05',
            planEnd: '2027-01-05',
          },
        },
      },
    };
    expect(widok('2027-01-02', 'faktyczny', zero)?.kondygnacjeMurow).toBe(1);
  });

  it('opcje harmonogramu: przerwa opóźnia krok, więc na dniu bryła ma mniej części; bez opcji jak dotąd', () => {
    const strop = harmonogram(proces, projekt, '2030-01-01').kroki.find(
      (k) => k.id === 'strop-nad-parterem',
    );
    const dzien = strop?.plan?.koniec as string;
    const przerwy = new Map([
      [
        'p1',
        { po: 'mury-parteru', przed: 'strop-nad-parterem', dni: 30, zrodlo: 'dane' as const },
      ],
    ]);
    const bez = widokBudowyNaDzien(proces, model, projekt, dzien, 'plan');
    expect(widokBudowyNaDzien(proces, model, projekt, dzien, 'plan', undefined, {})).toEqual(bez);
    expect(bez?.czesci).toContain('stropy');
    const z = widokBudowyNaDzien(proces, model, projekt, dzien, 'plan', undefined, { przerwy });
    expect(z?.czesci).not.toContain('stropy');
    expect(z?.czesci.length).toBeLessThan(bez?.czesci.length as number);
  });

  it('własność: dzień później ⊇ części dnia wcześniej (plan), liczniki nie maleją', () => {
    fc.assert(
      fc.property(fc.integer({ min: -30, max: 1100 }), fc.integer({ min: 0, max: 400 }), (n, k) => {
        const a = widok(dodajDni('2028-05-01', n) as string) as NonNullable<
          ReturnType<typeof widok>
        >;
        const b = widok(dodajDni('2028-05-01', n + k) as string) as NonNullable<
          ReturnType<typeof widok>
        >;
        for (const c of a.czesci) expect(b.czesci).toContain(c);
        for (const o of a.obiekty) expect(b.obiekty).toContain(o);
        expect(b.kondygnacjeMurow).toBeGreaterThanOrEqual(a.kondygnacjeMurow);
        expect(b.kondygnacjeStropow).toBeGreaterThanOrEqual(a.kondygnacjeStropow);
        const nr = (e: string) => proces.etapy.findIndex((x) => x.id === e);
        expect(nr(b.etapId)).toBeGreaterThanOrEqual(nr(a.etapId));
      }),
    );
  });

  it('każdy krok z modelu jest krokiem procesu o przypisanych częściach (spójność z danymi)', () => {
    const idy = new Set(wszystkieKroki(proces).map((x) => x.id));
    expect(model.kroki.every((k) => idy.has(k.krok))).toBe(true);
  });
});
