import { describe, expect, it } from 'vitest';
import { ostrzezenieEksportu } from '@/app/eksportRodo';
import { operacjaPolaPunktu } from '@/app/listyUi';
import {
  noweIdProtokolu,
  operacjaProtokolow,
  opisWartosci,
  ostrzezeniePdfProtokolu,
  zbudujProtokol,
} from '@/app/protokolyUi';
import { schematDanychProtokolow } from '@/budowa/protokoly';
import surowe from '@dane/budowa/protokoly.json';

// E22-04c: logika formularza protokołów (bez Reacta) i zmiana pól zagnieżdżonych punktu.

const woda = schematDanychProtokolow.parse(surowe).rodzaje.find((r) => r.id === 'woda');
if (woda === undefined) throw new Error('rodzaj woda');
const forma = (pola: Record<string, string>, reszta: Record<string, string> = {}) => ({
  rodzajId: 'woda',
  on: '2027-06-10',
  pola,
  result: 'pass',
  signedBy: '',
  notes: '',
  ...reszta,
});

describe('zbudujProtokol', () => {
  it('wartości całkowite, puste pola pomijane, podpis i notatka opcjonalne', () => {
    const w = zbudujProtokol(
      woda,
      forma(
        { 'cisnienie-proby': ' 900 ', 'czas-proby': '30', 'brak-przeciekow': '1' },
        { signedBy: ' Jan ' },
      ),
      'pr-woda-x',
    );
    expect(w.bledy).toEqual({});
    expect(w.protokol).toEqual({
      id: 'pr-woda-x',
      kind: 'woda',
      on: '2027-06-10',
      values: { 'cisnienie-proby': 900, 'czas-proby': 30, 'brak-przeciekow': 1 },
      result: 'pass',
      signedBy: 'Jan',
    });
  });
  it.each(['9,5', '9.5', '1e3', 'abc', '12345678901'])('wartość „%s” → błąd przy polu', (t) => {
    const w = zbudujProtokol(woda, forma({ 'cisnienie-proby': t }), 'pr-x');
    expect(w.protokol).toBeNull();
    expect(w.bledy['cisnienie-proby']).toContain('liczbę całkowitą');
  });
  it('brak wyniku, brak wartości i zła data nie tworzą protokołu', () => {
    expect(
      zbudujProtokol(woda, forma({ 'czas-proby': '3' }, { result: '' }), 'p').bledy.wynik,
    ).toBeDefined();
    expect(zbudujProtokol(woda, forma({}), 'p').protokol).toBeNull();
    expect(
      zbudujProtokol(woda, forma({ 'czas-proby': '3' }, { on: '' }), 'p').bledy.data,
    ).toBeDefined();
  });
});

describe('operacje protokołów i pól zagnieżdżonych', () => {
  const projekt = { checks: { state: {}, custom: [] } };
  const protokol = {
    id: 'pr-woda-1',
    kind: 'woda',
    on: '2027-06-10',
    values: { 'czas-proby': 30 },
    result: 'pass' as const,
  };
  it('dodanie i usunięcie to jedna setCheckState; usunięcie ostatniego czyści pole', () => {
    const dodaj = operacjaProtokolow('in-woda-proba', projekt, (s) => [...s, protokol]);
    expect(dodaj).toEqual({
      type: 'setCheckState',
      itemId: 'in-woda-proba',
      state: { protocols: [protokol] },
    });
    const z = { checks: { state: { 'in-woda-proba': { protocols: [protokol] } }, custom: [] } };
    expect(
      operacjaProtokolow('in-woda-proba', z, (s) => s.filter((x) => x.id !== 'pr-woda-1')),
    ).toEqual({
      type: 'setCheckState',
      itemId: 'in-woda-proba',
      state: null,
    });
  });
  it('zmiana wartości wewnątrz repeat/period jest zmianą (nie „bez zmian”)', () => {
    const stary = {
      checks: { state: { p: { repeat: { from: '2027-01-01', everyMonths: 3 } } }, custom: [] },
    };
    expect(
      operacjaPolaPunktu('p', stary, { repeat: { from: '2027-01-01', everyMonths: 3 } }),
    ).toBeNull();
    expect(
      operacjaPolaPunktu('p', stary, { repeat: { from: '2027-01-01', everyMonths: 6 } }),
    ).not.toBeNull();
    const okres = { checks: { state: { p: { period: { from: '2027-01-01' } } }, custom: [] } };
    expect(
      operacjaPolaPunktu('p', okres, { period: { from: '2027-01-01', months: 24 } }),
    ).not.toBeNull();
    expect(operacjaPolaPunktu('p', stary, { repeat: null })).toMatchObject({ state: null });
  });
  it('nowe id jest unikalne i zgodne ze schematem id', () => {
    const z = { checks: { state: { p: { protocols: [protokol] } }, custom: [] } };
    const id = noweIdProtokolu('woda', z);
    expect(id).toMatch(/^pr-woda-[a-z0-9]{8}$/);
    expect(id).not.toBe('pr-woda-1');
  });
});

describe('opisy', () => {
  it('opis wartości z jednostkami i tak/nie', () => {
    expect(
      opisWartosci(woda, {
        id: 'x',
        kind: 'woda',
        on: '2027-06-10',
        values: { 'cisnienie-proby': 900, 'brak-przeciekow': 1 },
        result: 'fail',
      }),
    ).toBe('Ciśnienie próby: 900 kPa; Brak widocznych przecieków: tak');
  });
  it('ostrzeżenie RODO wymienia podpisującego i notatkę; bez nich brak', () => {
    expect(ostrzezeniePdfProtokolu({ signedBy: 'Jan Testowy' })).toContain('Jan Testowy');
    expect(ostrzezeniePdfProtokolu({ notes: 'x' })).toContain('notatkę');
    expect(ostrzezeniePdfProtokolu({})).toBeNull();
  });
});

describe('eksport pliku (RODO)', () => {
  const baza = { construction: undefined };
  const pr = (extra: object) => ({
    id: 'x',
    kind: 'woda',
    on: '2027-06-10',
    values: { 'czas-proby': 1 },
    result: 'pass' as const,
    ...extra,
  });
  it('podpisujący albo notatka protokołu to dane osobowe w ostrzeżeniu', () => {
    const z = (p: object) => ({
      ...baza,
      checks: { state: { 'in-woda-proba': { protocols: [pr(p)] } }, custom: [] },
    });
    expect(ostrzezenieEksportu(z({ signedBy: 'Jan' }))).toContain('podpisujących');
    expect(ostrzezenieEksportu(z({ notes: 'n' }))).toContain('RODO');
    expect(ostrzezenieEksportu(z({}))).toBeNull();
  });
});
