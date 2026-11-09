import { applyPatches } from 'immer';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import { zastosuj } from '@/projekt/operacje';
import {
  MAKS_WPISOW_NOTATNIKA,
  MAKS_WYKONAWCOW,
  ProjektSchemat,
  type KrokBudowy,
  type Projekt,
  type WpisNotatnika,
  type Wykonawca,
} from '@/projekt/schemat';

// E16-01b (ADR-041): operacje planu budowy, kroków, wykonawców i notatnika.

const CZAS = new Date('2026-11-09T12:00:00.000Z');
const PROCES = 'dom-jednorodzinny';

const wykonawca = (nad: Partial<Wykonawca> = {}): Wykonawca => ({
  id: 'wyk-1',
  name: 'Ekipa murarska',
  trade: 'murarz',
  ...nad,
});

const wpis = (nad: Partial<WpisNotatnika> = {}): WpisNotatnika => ({
  id: 'wpis-1',
  date: '2027-05-12',
  stageId: 'stan-zero',
  kind: 'note',
  text: 'Wylany chudy beton.',
  photos: ['zdj-abcdef123456'],
  ...nad,
});

const krok = (nad: Partial<KrokBudowy> = {}): KrokBudowy => ({
  status: 'doing',
  planStart: '2027-05-01',
  planEnd: '2027-05-20',
  ...nad,
});

/** Wykonanie + cofnij (stan sprzed, `toEqual`) + ponów (stan po) + łatki odwrotne. */
function wykonajICofnij(p: Projekt, op: unknown): Projekt {
  const w = wykonaj(nowaHistoria(p), op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  const cofniety = cofnij(w.wartosc);
  expect(cofniety.projekt).toEqual(p);
  expect(ponow(cofniety).projekt).toEqual(w.wartosc.projekt);
  return w.wartosc.projekt;
}

const odrzuc = (p: Projekt, op: unknown) => {
  const w = zastosuj(p, op, CZAS);
  if (w.ok) throw new Error('operacja przyjęta');
  return w.blad;
};

const plan = (start?: string) => ({
  type: 'setConstructionPlan',
  plan: { processId: PROCES, ...(start && { start }) },
});

/** Projekt demo z planem budowy, wykonawcą, krokiem z wykonawcą i wpisem. */
function zPlanem(): Projekt {
  let p = wykonajICofnij(projektDemo(), plan('2027-04-01'));
  p = wykonajICofnij(p, { type: 'setContractor', contractor: wykonawca() });
  p = wykonajICofnij(p, {
    type: 'setConstructionStep',
    stepId: 'fundamenty',
    step: krok({ contractorId: 'wyk-1' }),
  });
  return wykonajICofnij(p, { type: 'setJournalEntry', entry: wpis() });
}

describe('setConstructionPlan (ADR-041)', () => {
  it('tworzy plan z pustymi listami; zmienia proces i start, zostawiając kroki', () => {
    const p = wykonajICofnij(projektDemo(), plan('2027-04-01'));
    expect(p.construction).toEqual({
      processId: PROCES,
      start: '2027-04-01',
      steps: {},
      contractors: [],
      journal: [],
    });
    const z = zPlanem();
    const bezStartu = wykonajICofnij(z, plan());
    expect(bezStartu.construction?.start).toBeUndefined();
    expect('start' in (bezStartu.construction ?? {})).toBe(false);
    expect(bezStartu.construction?.steps).toEqual(z.construction?.steps);
    const inny = wykonajICofnij(z, {
      type: 'setConstructionPlan',
      plan: { processId: 'dom-z-poddaszem', start: '2028-02-29' },
    });
    expect(inny.construction).toMatchObject({ processId: 'dom-z-poddaszem', start: '2028-02-29' });
  });

  it('null usuwa cały stan budowy; cofnij przywraca go w całości (toEqual)', () => {
    const z = zPlanem();
    const bez = wykonajICofnij(z, { type: 'setConstructionPlan', plan: null });
    expect('construction' in bez).toBe(false);
    // Usunięcie, gdy planu nie ma — bez zmian (ale wpis w historii).
    const nic = wykonajICofnij(projektDemo(), { type: 'setConstructionPlan', plan: null });
    expect({ ...nic, history: [] }).toEqual(projektDemo());
  });

  it('odrzucenie: zła data, zły proces, nieznane pole', () => {
    const p = projektDemo();
    expect(
      odrzuc(p, { type: 'setConstructionPlan', plan: { processId: PROCES, start: '2027-02-29' } })
        .kod,
    ).toBe('niepoprawna-operacja');
    expect(odrzuc(p, { type: 'setConstructionPlan', plan: { processId: 'Dom' } }).kod).toBe(
      'niepoprawna-operacja',
    );
    expect(
      odrzuc(p, { type: 'setConstructionPlan', plan: { processId: PROCES, steps: {} } }).kod,
    ).toBe('niepoprawna-operacja');
  });
});

describe('setConstructionStep (ADR-041)', () => {
  it('cały rekord kroku: ustawia, zastępuje, null — krok nietknięty', () => {
    let p = zPlanem();
    p = wykonajICofnij(p, {
      type: 'setConstructionStep',
      stepId: 'fundamenty',
      step: { status: 'done', start: '2027-05-03', end: '2027-05-03' },
    });
    // Zastąpienie całego rekordu — contractorId i daty planu znikają.
    expect(p.construction?.steps.fundamenty).toEqual({
      status: 'done',
      start: '2027-05-03',
      end: '2027-05-03',
    });
    p = wykonajICofnij(p, { type: 'setConstructionStep', stepId: 'fundamenty', step: null });
    expect(p.construction?.steps).toEqual({});
    // null dla kroku nietkniętego — bez zmian w krokach.
    const nic = wykonajICofnij(p, { type: 'setConstructionStep', stepId: 'dach', step: null });
    expect(nic.construction?.steps).toEqual({});
  });

  it('odrzucenie: brak planu, nieznany wykonawca, koniec przed początkiem', () => {
    expect(
      odrzuc(projektDemo(), { type: 'setConstructionStep', stepId: 'dach', step: krok() }),
    ).toEqual({ kod: 'brak-planu-budowy', komunikaty: ['Najpierw utwórz plan budowy'] });
    const z = zPlanem();
    expect(
      odrzuc(z, {
        type: 'setConstructionStep',
        stepId: 'dach',
        step: krok({ contractorId: 'wyk-9' }),
      }).kod,
    ).toBe('brak-wykonawcy');
    expect(
      odrzuc(z, {
        type: 'setConstructionStep',
        stepId: 'dach',
        step: krok({ planEnd: '2027-04-30' }),
      }).kod,
    ).toBe('niepoprawna-operacja');
  });

  it('krok listy kontrolnej (ADR-041): batch [setChecklistStep, setConstructionStep] — jedna zmiana, jedno cofnij', () => {
    const z = zPlanem();
    const op = {
      type: 'batch',
      ops: [
        { type: 'setChecklistStep', step: 'projekt', done: true },
        {
          type: 'setConstructionStep',
          stepId: 'projekt-budowlany',
          step: { status: 'done', end: '2027-03-01' },
        },
      ],
    };
    const p = wykonajICofnij(z, op);
    expect(p.checklist).toEqual(['projekt']);
    expect(p.construction?.steps['projekt-budowlany']?.status).toBe('done');
    expect(p.history).toHaveLength(z.history.length + 1);
    // Atomowość: drugi element odrzucony → lista kontrolna też bez zmian.
    const zly = odrzuc(z, {
      ...op,
      ops: [
        op.ops[0],
        { type: 'setConstructionStep', stepId: 'x', step: krok({ contractorId: 'wyk-9' }) },
      ],
    });
    expect(zly.komunikaty[0]).toMatch(/^Operacja 2:/);
  });
});

describe('wykonawcy (ADR-041)', () => {
  it('setContractor: dodaje i zastępuje w miejscu listy', () => {
    let p = zPlanem();
    p = wykonajICofnij(p, { type: 'setContractor', contractor: wykonawca({ id: 'wyk-2' }) });
    p = wykonajICofnij(p, {
      type: 'setContractor',
      contractor: wykonawca({ name: 'Murarze S.C.', contact: 'tel. 600 000 000' }),
    });
    expect(p.construction?.contractors.map((w) => [w.id, w.name])).toEqual([
      ['wyk-1', 'Murarze S.C.'],
      ['wyk-2', 'Ekipa murarska'],
    ]);
  });

  it('removeContractor: kaskada — kroki tracą contractorId; cofnij → toEqual', () => {
    let p = zPlanem();
    p = wykonajICofnij(p, { type: 'setContractor', contractor: wykonawca({ id: 'wyk-2' }) });
    p = wykonajICofnij(p, {
      type: 'setConstructionStep',
      stepId: 'dach',
      step: krok({ contractorId: 'wyk-2' }),
    });
    const po = wykonajICofnij(p, { type: 'removeContractor', contractorId: 'wyk-1' });
    expect(po.construction?.contractors.map((w) => w.id)).toEqual(['wyk-2']);
    expect(po.construction?.steps.fundamenty).toEqual(krok());
    expect('contractorId' in (po.construction?.steps.fundamenty ?? {})).toBe(false);
    expect(po.construction?.steps.dach?.contractorId).toBe('wyk-2');
  });

  it('odrzucenie: brak planu, nieznany wykonawca, limit 50, zła nazwa', () => {
    expect(odrzuc(projektDemo(), { type: 'setContractor', contractor: wykonawca() }).kod).toBe(
      'brak-planu-budowy',
    );
    expect(odrzuc(projektDemo(), { type: 'removeContractor', contractorId: 'wyk-1' }).kod).toBe(
      'brak-planu-budowy',
    );
    const z = zPlanem();
    expect(odrzuc(z, { type: 'removeContractor', contractorId: 'wyk-9' }).kod).toBe(
      'brak-wykonawcy',
    );
    expect(odrzuc(z, { type: 'setContractor', contractor: wykonawca({ name: ' ' }) }).kod).toBe(
      'niepoprawna-operacja',
    );
    const ops = Array.from({ length: MAKS_WYKONAWCOW - 1 }, (_, i) => ({
      type: 'setContractor',
      contractor: wykonawca({ id: `w-${i}` }),
    }));
    const pelny = zastosuj(z, { type: 'batch', ops }, CZAS);
    if (!pelny.ok) throw new Error(pelny.blad.komunikaty.join('; '));
    const p = pelny.wartosc.projekt;
    expect(p.construction?.contractors).toHaveLength(50);
    expect(
      odrzuc(p, { type: 'setContractor', contractor: wykonawca({ id: 'w-50' }) }).komunikaty[0],
    ).toMatch(/50 wykonawców/);
    // Zastąpienie przy pełnej liście — przyjęte.
    expect(zastosuj(p, { type: 'setContractor', contractor: wykonawca() }, CZAS).ok).toBe(true);
  });
});

describe('notatnik budowy (ADR-041)', () => {
  it('setJournalEntry: dodaje i zastępuje w miejscu; removeJournalEntry usuwa', () => {
    let p = zPlanem();
    p = wykonajICofnij(p, {
      type: 'setJournalEntry',
      entry: wpis({ id: 'wpis-2', kind: 'problem' }),
    });
    p = wykonajICofnij(p, {
      type: 'setJournalEntry',
      entry: wpis({ text: 'Poprawka: beton B25.', photos: [] }),
    });
    expect(p.construction?.journal.map((w) => [w.id, w.text])).toEqual([
      ['wpis-1', 'Poprawka: beton B25.'],
      ['wpis-2', 'Wylany chudy beton.'],
    ]);
    p = wykonajICofnij(p, { type: 'removeJournalEntry', entryId: 'wpis-1' });
    expect(p.construction?.journal.map((w) => w.id)).toEqual(['wpis-2']);
  });

  it('odrzucenie: brak planu, nieznany wpis, za długi tekst, 13 zdjęć, limit 1000', () => {
    expect(odrzuc(projektDemo(), { type: 'setJournalEntry', entry: wpis() }).kod).toBe(
      'brak-planu-budowy',
    );
    expect(odrzuc(projektDemo(), { type: 'removeJournalEntry', entryId: 'wpis-1' }).kod).toBe(
      'brak-planu-budowy',
    );
    const z = zPlanem();
    expect(odrzuc(z, { type: 'removeJournalEntry', entryId: 'wpis-9' }).kod).toBe('brak-wpisu');
    expect(
      odrzuc(z, { type: 'setJournalEntry', entry: wpis({ text: 'x'.repeat(2001) }) }).kod,
    ).toBe('niepoprawna-operacja');
    const zdjecia = Array.from({ length: 13 }, (_, i) => `zdj-${String(i).padStart(12, '0')}`);
    expect(odrzuc(z, { type: 'setJournalEntry', entry: wpis({ photos: zdjecia }) }).kod).toBe(
      'niepoprawna-operacja',
    );
    const ops = Array.from({ length: MAKS_WPISOW_NOTATNIKA - 1 }, (_, i) => ({
      type: 'setJournalEntry',
      entry: wpis({ id: `w-${i}`, photos: [] }),
    }));
    const pelny = zastosuj(z, { type: 'batch', ops }, CZAS);
    if (!pelny.ok) throw new Error(pelny.blad.komunikaty.join('; '));
    const p = pelny.wartosc.projekt;
    expect(p.construction?.journal).toHaveLength(1000);
    expect(
      odrzuc(p, { type: 'setJournalEntry', entry: wpis({ id: 'w-1000' }) }).komunikaty[0],
    ).toMatch(/1000 wpisów/);
    expect(zastosuj(p, { type: 'setJournalEntry', entry: wpis() }, CZAS).ok).toBe(true);
  });
});

describe('wydajność: „Zaplanuj od daty” (ADR-041)', () => {
  it('batch setConstructionPlan + 100 × setConstructionStep < 100 ms (najlepszy z 3), łatki odwrotne = stan wyjściowy', () => {
    const p = projektDemo();
    const ops = [
      plan('2027-04-01'),
      ...Array.from({ length: 100 }, (_, i) => ({
        type: 'setConstructionStep',
        stepId: `krok-${i}`,
        step: krok(),
      })),
    ];
    let najlepszy = Infinity;
    let wynik: ReturnType<typeof zastosuj> | null = null;
    for (let k = 0; k < 3; k++) {
      const t = performance.now();
      wynik = zastosuj(p, { type: 'batch', ops }, CZAS);
      najlepszy = Math.min(najlepszy, performance.now() - t);
    }
    if (!wynik?.ok) throw new Error('batch');
    expect(Object.keys(wynik.wartosc.projekt.construction?.steps ?? {})).toHaveLength(100);
    expect(applyPatches(wynik.wartosc.projekt, wynik.wartosc.latkiOdwrotne)).toEqual(p);
    expect(najlepszy).toBeLessThan(100);
  });
});

describe('własność: losowe ciągi operacji budowy (E16-01b)', () => {
  const idWykonawcy = fc.constantFrom('wyk-1', 'wyk-2', 'wyk-3');
  const idWpisu = fc.constantFrom('wpis-1', 'wpis-2', 'wpis-3');
  const dzien = fc
    .date({
      min: new Date('2027-01-01T00:00:00Z'),
      max: new Date('2028-12-31T00:00:00Z'),
      noInvalidDate: true,
    })
    .map((d) => d.toISOString().slice(0, 10));
  const operacja = fc.oneof(
    fc.record({
      type: fc.constant('setConstructionPlan'),
      plan: fc.option(
        fc.record(
          { processId: fc.constantFrom(PROCES, 'inny'), start: dzien },
          { requiredKeys: ['processId'] },
        ),
        { nil: null },
      ),
    }),
    fc.record({
      type: fc.constant('setConstructionStep'),
      stepId: fc.constantFrom('fundamenty', 'dach', 'projekt'),
      step: fc.option(
        fc.record(
          {
            status: fc.constantFrom('todo', 'doing', 'done', 'skipped'),
            planStart: dzien,
            planEnd: dzien,
            contractorId: idWykonawcy,
            notes: fc.string({ maxLength: 20 }),
          },
          { requiredKeys: ['status'] },
        ),
        { nil: null },
      ),
    }),
    fc.record({
      type: fc.constant('setContractor'),
      contractor: fc.record({ id: idWykonawcy, name: fc.constantFrom('Ekipa', 'Dekarz', ' ') }),
    }),
    fc.record({ type: fc.constant('removeContractor'), contractorId: idWykonawcy }),
    fc.record({
      type: fc.constant('setJournalEntry'),
      entry: fc.record({
        id: idWpisu,
        date: dzien,
        stageId: fc.constant('stan-zero'),
        kind: fc.constantFrom('note', 'problem'),
        text: fc.constantFrom('Beton', 'Odbiór', ''),
        photos: fc.constant([] as string[]),
      }),
    }),
    fc.record({ type: fc.constant('removeJournalEntry'), entryId: idWpisu }),
    fc.record({
      type: fc.constant('setChecklistStep'),
      step: fc.constantFrom('projekt', 'odbior'),
      done: fc.boolean(),
    }),
  );

  it('każda udana — cofnij daje stan sprzed, ponów stan po, wynik poprawny; odrzucona nic nie zmienia; cofnięcie wszystkiego = start', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.array(fc.oneof(operacja, fc.array(operacja, { minLength: 1, maxLength: 4 })), {
          minLength: 1,
          maxLength: 12,
        }),
        (zPlanemNaStart, lista) => {
          const start = zPlanemNaStart ? zPlanem() : projektDemo();
          let stan = nowaHistoria(start);
          for (const x of lista) {
            const op = Array.isArray(x) ? { type: 'batch', ops: x } : x;
            const przed = stan.projekt;
            const w = wykonaj(stan, op, CZAS);
            if (!w.ok) {
              expect(stan.projekt).toBe(przed);
              continue;
            }
            expect(ProjektSchemat.safeParse(w.wartosc.projekt).success).toBe(true);
            const cofniety = cofnij(w.wartosc);
            expect(cofniety.projekt).toEqual(przed);
            expect(ponow(cofniety).projekt).toEqual(w.wartosc.projekt);
            stan = w.wartosc;
          }
          while (stan.cofnij.length > 0) stan = cofnij(stan);
          expect(stan.projekt).toEqual(start);
        },
      ),
      { numRuns: 200 },
    );
  });
});
