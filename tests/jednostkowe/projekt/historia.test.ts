import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import {
  cofnij,
  LIMIT_COFANIA,
  nowaHistoria,
  ponow,
  wykonaj,
  type StanHistorii,
} from '@/projekt/historia';
import { ProjektSchemat } from '@/projekt/schemat';
import { pierwszyDom } from '../pomocnicze';

const CZAS = new Date('2026-10-27T12:00:00.000Z');

function krok(stan: StanHistorii, op: unknown): StanHistorii {
  const w = wykonaj(stan, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc;
}

const id = fc.constantFrom('dom-1', 'dom-2', 'dom-3', 'nie-ma');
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
        fc.record({ type: fc.constant('shed'), fall: fc.constantFrom('N', 'E', 'S', 'W') }),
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
    side: fc.constantFrom('N', 'E', 'S', 'W'),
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
  fc.record({
    type: fc.constant('setVertex'),
    index: fc.integer({ min: 0, max: 5 }),
    point: fc.tuple(mm, mm),
  }),
  // Śmieci: nieznany typ, ułamkowe milimetry.
  fc.record({ type: fc.constant('teleport'), id }),
  fc.record({ type: fc.constant('move'), id, to: fc.tuple(fc.double(), fc.double()) }),
);

describe('historia — cofnij i ponów', () => {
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
  });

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
