import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import { zastosuj } from '@/projekt/operacje';
import { ProjektSchemat, type Projekt } from '@/projekt/schemat';

// E4-09, ADR-033: wybrana procedura i postęp listy kontrolnej w projekcie (schemat 11).
const CZAS = new Date('2026-10-30T12:00:00Z');

function ok(p: Projekt, op: unknown): Projekt {
  const w = zastosuj(p, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
  return w.wartosc.projekt;
}

describe('setProcedure', () => {
  it('ustawia, zmienia i usuwa wybór; cofnij przywraca', () => {
    let stan = nowaHistoria(projektDemo());
    const w = wykonaj(stan, { type: 'setProcedure', objectId: 'dom-1', procedure: 'permit' }, CZAS);
    if (!w.ok) throw new Error('odrzucona');
    stan = w.wartosc;
    expect(stan.projekt.procedures).toEqual({ 'dom-1': 'permit' });
    expect(cofnij(stan).projekt).not.toHaveProperty('procedures');
    const zmieniony = ok(stan.projekt, {
      type: 'setProcedure',
      objectId: 'dom-1',
      procedure: 'notification',
    });
    expect(zmieniony.procedures).toEqual({ 'dom-1': 'notification' });
    const bez = ok(zmieniony, { type: 'setProcedure', objectId: 'dom-1', procedure: null });
    expect(bez).not.toHaveProperty('procedures');
    expect(
      ok(projektDemo(), { type: 'setProcedure', objectId: 'dom-1', procedure: null }),
    ).not.toHaveProperty('procedures');
  });

  it('odrzuca nieznany obiekt i nieznaną procedurę', () => {
    const w = zastosuj(projektDemo(), {
      type: 'setProcedure',
      objectId: 'brak',
      procedure: 'permit',
    });
    expect(!w.ok && w.blad.kod).toBe('brak-obiektu');
    const z = zastosuj(projektDemo(), {
      type: 'setProcedure',
      objectId: 'dom-1',
      procedure: 'zakaz',
    });
    expect(!z.ok && z.blad.kod).toBe('niepoprawna-operacja');
  });

  it('usunięcie obiektu usuwa jego procedurę (także w operacji zbiorczej)', () => {
    let p = ok(projektDemo(), { type: 'setProcedure', objectId: 'dom-1', procedure: 'permit' });
    p = ok(p, {
      type: 'addObject',
      object: {
        id: 'studnia-1',
        type: 'well',
        pos: [1000, 30000],
        rot: 0,
        size: [1000, 1000],
        kind: 'dug',
      },
    });
    p = ok(p, { type: 'setProcedure', objectId: 'studnia-1', procedure: 'exempt' });
    const bezDomu = ok(p, { type: 'removeObject', id: 'dom-1' });
    expect(bezDomu.procedures).toEqual({ 'studnia-1': 'exempt' });
    const pusty = ok(p, {
      type: 'batch',
      ops: [
        { type: 'removeObject', id: 'dom-1' },
        { type: 'removeObject', id: 'studnia-1' },
      ],
    });
    expect(pusty).not.toHaveProperty('procedures');
    expect(ok(projektDemo(), { type: 'removeObject', id: 'dom-1' })).not.toHaveProperty(
      'procedures',
    );
  });

  it('schemat: procedura nieistniejącego obiektu i powtórzony krok są błędem', () => {
    expect(
      ProjektSchemat.safeParse({ ...projektDemo(), procedures: { brak: 'permit' } }).success,
    ).toBe(false);
    expect(ProjektSchemat.safeParse({ ...projektDemo(), checklist: ['a', 'a'] }).success).toBe(
      false,
    );
  });
});

describe('setChecklistStep', () => {
  it('oznacza i odznacza krok; powtórne oznaczenie nie dubluje', () => {
    let p = ok(projektDemo(), { type: 'setChecklistStep', step: 'projekt', done: true });
    p = ok(p, { type: 'setChecklistStep', step: 'projekt', done: true });
    p = ok(p, { type: 'setChecklistStep', step: 'odbior', done: true });
    expect(p.checklist).toEqual(['projekt', 'odbior']);
    p = ok(p, { type: 'setChecklistStep', step: 'projekt', done: false });
    expect(p.checklist).toEqual(['odbior']);
    p = ok(p, { type: 'setChecklistStep', step: 'odbior', done: false });
    expect(p).not.toHaveProperty('checklist');
  });
});
