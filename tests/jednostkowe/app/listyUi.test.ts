import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { noweIdPunktuWlasnego, operacjeOdhacz, operacjeStatusuPunktu } from '@/app/listyUi';
import { PunktWlasnySchemat, type Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';

/** E21-05a: składanie operacji odhaczenia i id punktu własnego — na wzorcu `listy-dom`. */
const w = wczytajTekst(
  readFileSync(
    fileURLToPath(new URL('../../wzorcowe/listy-dom.planer.json', import.meta.url)),
    'utf8',
  ),
);
if (!w.ok) throw new Error(w.blad.komunikat);
const projekt: Projekt = w.wartosc.projekt;
const DZIS = '2027-07-01';

const zwykly = { id: 'sz-nowy', listaKontrolna: null };
const zChecklist = { id: 't-dz-mpzp', listaKontrolna: 'wypis-mpzp-wz' };

describe('operacjeStatusuPunktu', () => {
  it('odhaczenie zwykłego punktu: jedna operacja setCheckState z datą', () => {
    expect(operacjeOdhacz(zwykly, projekt, DZIS, true)).toEqual({
      type: 'setCheckState',
      itemId: 'sz-nowy',
      state: { status: 'done', on: DZIS },
    });
  });

  it('odznaczenie punktu bez innych pól usuwa wpis; z notatką zostawia resztę', () => {
    const z = (stan: object): Projekt =>
      ({ ...projekt, checks: { state: { 'sz-nowy': stan }, custom: [] } }) as unknown as Projekt;
    expect(operacjeOdhacz(zwykly, z({ status: 'done', on: DZIS }), DZIS, false)).toEqual({
      type: 'setCheckState',
      itemId: 'sz-nowy',
      state: null,
    });
    expect(
      operacjeOdhacz(zwykly, z({ status: 'done', on: DZIS, notes: 'x' }), DZIS, false),
    ).toEqual({
      type: 'setCheckState',
      itemId: 'sz-nowy',
      state: { notes: 'x' },
    });
  });

  it('„nie dotyczy” zachowuje pozostałe pola i zdejmuje datę', () => {
    const p = {
      ...projekt,
      checks: { state: { 'sz-nowy': { status: 'done', on: DZIS, who: 'Jan' } }, custom: [] },
    } as unknown as Projekt;
    expect(operacjeStatusuPunktu(zwykly, p, DZIS, 'na')).toEqual({
      type: 'setCheckState',
      itemId: 'sz-nowy',
      state: { who: 'Jan', status: 'na' },
    });
  });

  it('punkt z listą kontrolną: status w projekt.checklist, w stanie nie ma „done” (jedno źródło prawdy)', () => {
    const bez = { ...projekt, checklist: [], checks: undefined } as unknown as Projekt;
    expect(operacjeOdhacz(zChecklist, bez, DZIS, true)).toEqual({
      type: 'setChecklistStep',
      step: 'wypis-mpzp-wz',
      done: true,
    });
    // Odznaczenie punktu z wzorca (checklist + stan „done”): usuwa krok listy i czyści stan.
    expect(operacjeOdhacz(zChecklist, projekt, DZIS, false)).toEqual({
      type: 'batch',
      ops: [
        { type: 'setChecklistStep', step: 'wypis-mpzp-wz', done: false },
        { type: 'setCheckState', itemId: 't-dz-mpzp', state: null },
      ],
    });
  });

  it('brak zmiany → null', () => {
    expect(operacjeOdhacz(zwykly, projekt, DZIS, false)).toBeNull();
  });
});

describe('noweIdPunktuWlasnego', () => {
  it('pasuje do wzorca schematu i omija zajęte', () => {
    const zajete = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = noweIdPunktuWlasnego(zajete);
      expect(zajete.has(id)).toBe(false);
      expect(PunktWlasnySchemat.shape.id.safeParse(id).success).toBe(true);
      zajete.add(id);
    }
  });
});
