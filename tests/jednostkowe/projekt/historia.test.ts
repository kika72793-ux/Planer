import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny, TYPY_OBIEKTOW } from '@/projekt/domyslne';
import {
  cofnij,
  LIMIT_COFANIA,
  nowaHistoria,
  ponow,
  wykonaj,
  type StanHistorii,
} from '@/projekt/historia';
import { obrysL } from '@/projekt/obrys';
import { ProjektSchemat } from '@/projekt/schemat';
import { pierwszyDom } from '../pomocnicze';

const CZAS = new Date('2026-10-27T12:00:00.000Z');

function krok(stan: StanHistorii, op: unknown): StanHistorii {
  const w = wykonaj(stan, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc;
}

const id = fc.constantFrom('dom-1', 'dom-2', 'dom-3', 'obiekt-1', 'obiekt-2', 'nie-ma');
const mm = fc.integer({ min: -60_000, max: 60_000 });
const dodatnie = fc.integer({ min: 1, max: 20_000 });
const kat = fc.integer({ min: 0, max: 35_999 });

/** Losowe operacje — także niepoprawne, które muszą zostać odrzucone bez zmiany stanu. */
const operacja = fc.oneof(
  fc.record({ type: fc.constant('move'), id, to: fc.tuple(mm, mm) }),
  fc.record({ type: fc.constant('rotate'), id, rot: kat }),
  fc.record({ type: fc.constant('resize'), id, size: fc.tuple(dodatnie, dodatnie) }),
  fc.record({ type: fc.constant('setHeight'), id, height: dodatnie }),
  fc.record({
    type: fc.constant('setRoof'),
    id,
    roof: fc
      .oneof(
        fc.record({ type: fc.constantFrom('flat', 'hip') }),
        fc.record({ type: fc.constant('shed'), fall: fc.integer({ min: 0, max: 6 }) }),
        fc.record({ type: fc.constant('gable'), ridge: fc.constantFrom('x', 'y') }),
      )
      .chain((r) =>
        fc
          .record({
            pitch: fc.integer({ min: 0, max: 8999 }),
            overhang: fc.integer({ min: 0, max: 1500 }),
            windows: fc.constant([]),
          })
          .map((reszta) => ({ ...r, ...reszta })),
      ),
  }),
  fc.record({ type: fc.constant('removeObject'), id }),
  fc.record({
    type: fc.constant('addObject'),
    object: fc.record({
      id,
      type: fc.constant('house'),
      pos: fc.tuple(mm, mm),
      rot: kat,
      size: fc.tuple(dodatnie, dodatnie),
      height: dodatnie,
      roof: fc.constant({ type: 'flat', pitch: 0, overhang: 0, windows: [] }),
      walls: fc.constant([]),
    }),
  }),
  fc.record({
    type: fc.constant('setOpening'),
    objectId: id,
    side: fc.integer({ min: 0, max: 6 }),
    opening: fc.record({
      id: fc.constantFrom('okno-1', 'okno-2', 'drzwi-1'),
      kind: fc.constantFrom('window', 'door'),
      at: fc.integer({ min: 0, max: 12_000 }),
      width: fc.integer({ min: 1, max: 3000 }),
    }),
  }),
  fc.record({
    type: fc.constant('removeOpening'),
    objectId: id,
    openingId: fc.constantFrom('okno-1', 'okno-2', 'drzwi-1'),
  }),
  // Recenzja E2-03: obiekty wszystkich typów i ich operacje.
  fc.record({
    type: fc.constant('addObject'),
    object: fc
      .tuple(fc.constantFrom(...TYPY_OBIEKTOW), fc.constantFrom('obiekt-1', 'obiekt-2'), mm, mm)
      .map(([typ, i, x, y]) => obiektDomyslny(typ, i, [x, y])),
  }),
  fc.record({
    type: fc.constant('setFencePath'),
    id,
    points: fc.array(fc.tuple(mm, mm), { minLength: 2, maxLength: 4 }),
  }),
  fc.record({
    type: fc.constant('setGate'),
    objectId: id,
    gate: fc.record({
      id: fc.constantFrom('brama-1', 'furtka-1'),
      kind: fc.constantFrom('gate', 'wicket'),
      at: fc.integer({ min: 0, max: 12_000 }),
      width: fc.integer({ min: 1, max: 4000 }),
    }),
  }),
  fc.record({
    type: fc.constant('removeGate'),
    objectId: id,
    gateId: fc.constantFrom('brama-1', 'furtka-1'),
  }),
  fc.record({
    type: fc.constant('setAttributes'),
    id,
    attributes: fc.oneof(
      fc.record({ parking: fc.boolean() }),
      fc.record({ kind: fc.constantFrom('tank', 'treatment', 'dug', 'drilled') }),
      fc.record({ capacity: fc.integer({ min: 1, max: 20_000 }) }),
      fc.record({ shape: fc.constantFrom('rect', 'circle') }),
      fc.record({ elevation: fc.integer({ min: 0, max: 2000 }) }),
    ),
  }),
  fc.record({
    type: fc.constant('setVertex'),
    index: fc.integer({ min: 0, max: 5 }),
    point: fc.tuple(mm, mm),
  }),
  // E2-11: obrys „L”, powrót do prostokąta i obrys niepoprawny (zgodnie z ruchem zegara).
  fc.record({
    type: fc.constant('setOutline'),
    id,
    outline: fc.oneof(
      fc.constant(null),
      fc
        .tuple(dodatnie, dodatnie, dodatnie, dodatnie)
        .filter(([w, d, a, b]) => a < w && b < d)
        .map(([w, d, a, b]) => obrysL(w, d, a, b)),
      fc.constant([
        [0, 0],
        [0, 1000],
        [1000, 0],
      ]),
    ),
  }),
  // Śmieci: nieznany typ, ułamkowe milimetry.
  fc.record({ type: fc.constant('teleport'), id }),
  fc.record({ type: fc.constant('move'), id, to: fc.tuple(fc.double(), fc.double()) }),
);

describe('historia — cofnij i ponów', () => {
  it('nowe operacje (ogrodzenie, bramy, atrybuty) cofają się dokładnie', () => {
    const start = nowaHistoria(projektDemo());
    let stan = start;
    for (const op of [
      { type: 'addObject', object: obiektDomyslny('fence', 'obiekt-1', [0, 0]) },
      { type: 'addObject', object: obiektDomyslny('carport', 'obiekt-2', [1000, 30_000]) },
      {
        type: 'setGate',
        objectId: 'obiekt-1',
        gate: { id: 'b', kind: 'gate', at: 0, width: 3000 },
      },
      {
        type: 'setFencePath',
        id: 'obiekt-1',
        points: [
          [0, 0],
          [5000, 0],
        ],
      },
      { type: 'setAttributes', id: 'obiekt-2', attributes: { parking: false } },
      { type: 'removeGate', objectId: 'obiekt-1', gateId: 'b' },
    ]) {
      stan = krok(stan, op);
    }
    const koniec = stan.projekt;
    for (let i = 0; i < 6; i++) stan = cofnij(stan);
    expect(stan.projekt).toEqual(start.projekt);
    for (let i = 0; i < 6; i++) stan = ponow(stan);
    expect(stan.projekt).toEqual(koniec);
  });

  it('100 losowych operacji + cofnięcie wszystkich = projekt wyjściowy; ponów = stan końcowy', () => {
    fc.assert(
      fc.property(fc.array(operacja, { minLength: 100, maxLength: 100 }), (ops) => {
        const start = nowaHistoria(projektDemo());
        let stan = start;
        for (const op of ops) {
          const przed = structuredClone(stan.projekt);
          const w = wykonaj(stan, op, CZAS);
          if (w.ok) {
            stan = w.wartosc;
            expect(ProjektSchemat.safeParse(stan.projekt).success).toBe(true);
          } else {
            // Odrzucona operacja ma powód i nie zmienia projektu (projekt jest zamrożony
            // przez Immera — porównujemy z kopią sprzed próby).
            expect(w.blad.komunikaty.length).toBeGreaterThan(0);
            expect(stan.projekt).toEqual(przed);
          }
        }
        const koniec = stan.projekt;
        const liczbaKrokow = stan.cofnij.length;
        expect(liczbaKrokow).toBeGreaterThan(0);
        expect(koniec.history).toHaveLength(liczbaKrokow);

        for (let i = 0; i < 100; i++) stan = cofnij(stan);
        expect(stan.projekt).toEqual(start.projekt);
        expect(stan.cofnij).toHaveLength(0);
        expect(stan.ponow).toHaveLength(liczbaKrokow);

        for (let i = 0; i < 100; i++) stan = ponow(stan);
        expect(stan.projekt).toEqual(koniec);
      }),
      { numRuns: 50 },
    );
    // Limit czasu, nie asercje: 50 × 100 operacji trwa ok. 3 s, a pod obciążeniem (pokrycie,
    // równoległe e2e) przekraczało domyślne 5 s — świadoma zmiana opisana w dzienniku.
  }, 20_000);

  it('odrzucona operacja nie zmienia stanu (ta sama referencja) i zwraca błąd', () => {
    const stan = nowaHistoria(projektDemo());
    const w = wykonaj(stan, { type: 'move', id: 'nie-ma', to: [0, 0] }, CZAS);
    expect(w.ok).toBe(false);
    expect(stan).toEqual(nowaHistoria(projektDemo()));
  });

  it('nowa operacja czyści stos ponawiania', () => {
    let stan = krok(nowaHistoria(projektDemo()), { type: 'move', id: 'dom-1', to: [1, 1] });
    stan = cofnij(stan);
    expect(stan.ponow).toHaveLength(1);
    stan = krok(stan, { type: 'move', id: 'dom-1', to: [2, 2] });
    expect(stan.ponow).toHaveLength(0);
  });

  it('cofnij i ponów na pustych stosach nic nie robią', () => {
    const stan = nowaHistoria(projektDemo());
    expect(cofnij(stan)).toBe(stan);
    expect(ponow(stan)).toBe(stan);
  });

  it(`pamięta najwyżej ${LIMIT_COFANIA} kroków; najstarsze zostają w dzienniku projektu`, () => {
    let stan = nowaHistoria(projektDemo());
    for (let i = 1; i <= LIMIT_COFANIA + 5; i++) {
      stan = krok(stan, { type: 'move', id: 'dom-1', to: [i, 0] });
    }
    expect(stan.cofnij).toHaveLength(LIMIT_COFANIA);
    expect(stan.projekt.history).toHaveLength(LIMIT_COFANIA + 5);
    for (let i = 0; i < LIMIT_COFANIA + 5; i++) stan = cofnij(stan);
    // Cofnąć można do stanu po 5. operacji.
    expect(pierwszyDom(stan.projekt)?.pos).toEqual([5, 0]);
    expect(stan.projekt.history).toHaveLength(5);
  });
});
