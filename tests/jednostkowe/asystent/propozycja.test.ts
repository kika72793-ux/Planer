import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { przygotujPropozycje, type OpisZmian } from '@/asystent/propozycja';
import { zastosuj } from '@/projekt/operacje';
import { glebokoZamroz, projekt } from './wspolne';

const pusty: Omit<OpisZmian, 'dodane' | 'usuniete' | 'zmienione'> = {
  dzialka: false,
  droga: false,
  plan: false,
  inne: false,
};
const opis = (nad: Partial<OpisZmian>): OpisZmian => ({
  dodane: [],
  usuniete: [],
  zmienione: [],
  ...pusty,
  ...nad,
});
const demo = () => glebokoZamroz(projekt('demo'));
const blad = (w: ReturnType<typeof przygotujPropozycje>): string => (w.ok ? '' : w.blad);

describe('OpisZmian — 5 przypadków (wzorzec ręczny)', () => {
  const drzewo = {
    id: 'drzewo-1',
    type: 'tree',
    pos: [5000, 5000],
    rot: 0,
    size: [4000, 4000],
    kind: 'deciduous',
    height: 6000,
  };
  const przypadki: [string, unknown, OpisZmian][] = [
    [
      'przesunięcie domu',
      { type: 'move', id: 'dom-1', to: [6000, 12000] },
      opis({ zmienione: [{ id: 'dom-1', typ: 'house' }] }),
    ],
    [
      'usunięcie domu',
      { type: 'removeObject', id: 'dom-1' },
      opis({ usuniete: [{ id: 'dom-1', typ: 'house' }] }),
    ],
    [
      'droga i plan w jednym batchu (tablica)',
      [
        { type: 'setRoad', edge: null },
        { type: 'setLocalPlan', plan: { kind: 'WZ', reference: '', buildingLines: [] } },
      ],
      opis({ droga: true, plan: true }),
    ],
    [
      'nowa granica',
      {
        type: 'setBoundary',
        boundary: [
          [0, 0],
          [10000, 0],
          [10000, 10000],
          [0, 10000],
        ],
      },
      opis({ dzialka: true, droga: true }),
    ],
    [
      'wymiar ręczny',
      { type: 'addDimension', dimension: { id: 'w-1', a: [0, 0], b: [1000, 0] } },
      opis({ inne: true }),
    ],
  ];
  it.each(przypadki)('%s', (_n, wejscie, oczekiwany) => {
    const w = przygotujPropozycje(demo(), wejscie);
    if (!w.ok) throw new Error(w.blad);
    expect(w.wartosc.zmiany).toEqual(oczekiwany);
  });
  it('dodanie obiektu', () => {
    const w = przygotujPropozycje(demo(), { type: 'addObject', object: drzewo });
    if (!w.ok) throw new Error(w.blad);
    expect(w.wartosc.zmiany).toEqual(opis({ dodane: [{ id: 'drzewo-1', typ: 'tree' }] }));
  });
});

describe('przygotujPropozycje — wejście błędne', () => {
  const ob = (nad: object) => ({ type: 'move', id: 'dom-1', to: [1, 1], ...nad });
  it.each([
    ['nieznany typ', { type: 'wysadz' }],
    ['1,5 mm', ob({ to: [1.5, 1] })],
    ['NaN', ob({ to: [Number.NaN, 1] })],
    ['nieistniejące id', ob({ id: 'nie-ma' })],
    ['klucz __proto__', JSON.parse('{"type":"move","id":"dom-1","to":[1,1],"__proto__":{"x":1}}')],
    ['klucz constructor', ob({ constructor: 1 })],
    ['id constructor', ob({ id: 'constructor' })],
    ['pusta tablica', []],
    ['null', null],
    ['liczba', 5],
    ['tekst', 'move'],
    ['batch bez ops', { type: 'batch' }],
    ['batch z pustą listą', { type: 'batch', ops: [] }],
  ])('%s → błąd z opisem', (_n, wejscie) => {
    expect(blad(przygotujPropozycje(demo(), wejscie)).length).toBeGreaterThan(5);
  });
  it('batch ponad limit i limit domyślny', () => {
    const wiele = Array.from({ length: 201 }, () => ob({}));
    expect(blad(przygotujPropozycje(demo(), wiele))).toContain('Za dużo operacji');
    expect(blad(przygotujPropozycje(demo(), { type: 'batch', ops: wiele }))).toContain(
      'Za dużo operacji',
    );
    expect(przygotujPropozycje(demo(), wiele, { maks: 300 }).ok).toBe(true);
    expect(blad(przygotujPropozycje(demo(), [ob({}), ob({})], { maks: 1 }))).toContain(
      'najwyżej 1',
    );
  });
  it('błąd zastosowania w batchu wskazuje numer operacji', () => {
    const w = przygotujPropozycje(demo(), [ob({}), ob({ id: 'nie-ma' })]);
    expect(blad(w)).toContain('Operacja 2');
  });
  it('batch w tablicy jest rozwijany, batch z nie-tablicą ops traktowany jak zwykłe wejście', () => {
    const w = przygotujPropozycje(demo(), [{ type: 'batch', ops: [ob({}), ob({})] }, ob({})]);
    expect(w.ok && w.wartosc.operacja.type === 'batch' && w.wartosc.operacja.ops.length).toBe(3);
    expect(przygotujPropozycje(demo(), { type: 'batch', ops: 5 }).ok).toBe(false);
  });
  it('pojedyncza operacja zostaje pojedyncza, kilka → jeden batch', () => {
    const a = przygotujPropozycje(demo(), [ob({})]);
    expect(a.ok && a.wartosc.operacja.type).toBe('move');
    const b = przygotujPropozycje(demo(), [ob({}), ob({})]);
    expect(b.ok && b.wartosc.operacja.type).toBe('batch');
  });
  it('projekt wejściowy nietknięty (głęboko zamrożony, więc zmiana rzuciłaby wyjątek)', () => {
    const p = demo();
    const przed = JSON.stringify(p);
    expect(przygotujPropozycje(p, { type: 'removeObject', id: 'dom-1' }).ok).toBe(true);
    expect(przygotujPropozycje(p, { type: 'wysadz' }).ok).toBe(false);
    expect(JSON.stringify(p)).toBe(przed);
  });
});

describe('właściwość: nigdy wyjątek, sukces ⇔ zastosuj', () => {
  const p = demo();
  const operacja = fc.oneof(
    fc.record({
      type: fc.constant('move'),
      id: fc.constantFrom('dom-1', 'x'),
      to: fc.array(fc.integer(), { maxLength: 3 }),
    }),
    fc.record({
      type: fc.constant('setRoad'),
      edge: fc.oneof(fc.constant(null), fc.integer({ min: -2, max: 6 })),
    }),
    fc.record({ type: fc.constant('removeObject'), id: fc.constantFrom('dom-1', 'x') }),
  );
  it('dowolny JSON', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (w) => {
        const r = przygotujPropozycje(p, w);
        if (r.ok) expect(zastosuj(p, r.wartosc.operacja).ok).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
  it('wiarygodne operacje i listy operacji', () => {
    fc.assert(
      fc.property(fc.oneof(operacja, fc.array(operacja, { maxLength: 4 })), (w) => {
        const r = przygotujPropozycje(p, w);
        const lista = Array.isArray(w) ? w : [w];
        const z = zastosuj(p, lista.length === 1 ? lista[0] : { type: 'batch', ops: lista });
        expect(r.ok).toBe(z.ok);
        if (r.ok && z.ok) expect(r.wartosc.operacja).toEqual(z.wartosc.op);
      }),
      { numRuns: 300 },
    );
  });
});
