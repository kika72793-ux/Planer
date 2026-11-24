import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { utworzMagazyn } from '@/projekt/magazyn';
import { pierwszyDom } from '../pomocnicze';

const zegar = () => new Date('2026-10-27T12:00:00.000Z');

describe('magazyn projektu', () => {
  it('wykonaj → cofnij → ponów', () => {
    const m = utworzMagazyn(projektDemo(), zegar);
    expect(m.getState().wykonaj({ type: 'move', id: 'dom-1', to: [4000, 4000] })).toBe(true);
    expect(pierwszyDom(m.getState().historia.projekt)?.pos).toEqual([4000, 4000]);
    m.getState().cofnij();
    expect(m.getState().historia.projekt).toEqual(projektDemo());
    m.getState().ponow();
    expect(pierwszyDom(m.getState().historia.projekt)?.pos).toEqual([4000, 4000]);
  });

  it('zapamiętuje błąd odrzuconej operacji i czyści go przy następnej akcji', () => {
    const m = utworzMagazyn(projektDemo(), zegar);
    const przed = m.getState().historia;
    expect(m.getState().wykonaj({ type: 'move', id: 'nie-ma', to: [0, 0] })).toBe(false);
    expect(m.getState().ostatniBlad?.kod).toBe('brak-obiektu');
    expect(m.getState().historia).toBe(przed);
    m.getState().cofnij();
    expect(m.getState().ostatniBlad).toBeNull();
  });

  // 5. recenzja (D6): błąd pokazany przy polu nie trafia do ogólnego komunikatu.
  it('sprobuj zwraca błąd wołającemu i nie ustawia ostatniBlad', () => {
    const m = utworzMagazyn(projektDemo(), zegar);
    m.getState().wykonaj({ type: 'move', id: 'nie-ma', to: [0, 0] });
    const w = m.getState().sprobuj({ type: 'move', id: 'nie-ma', to: [0, 0] });
    expect(!w.ok && w.blad.kod).toBe('brak-obiektu');
    expect(m.getState().ostatniBlad).toBeNull();
    expect(m.getState().sprobuj({ type: 'move', id: 'dom-1', to: [5, 5] }).ok).toBe(true);
    expect(pierwszyDom(m.getState().historia.projekt)?.pos).toEqual([5, 5]);
  });

  it('wczytaj podmienia projekt i czyści historię cofania', () => {
    const m = utworzMagazyn(projektDemo(), zegar);
    m.getState().wykonaj({ type: 'move', id: 'dom-1', to: [1, 1] });
    const inny = { ...projektDemo(), objects: [] };
    expect(m.getState().numerWczytania).toBe(0);
    m.getState().wczytaj(inny);
    expect(m.getState().historia).toEqual({ projekt: inny, cofnij: [], ponow: [] });
    expect(m.getState().numerWczytania).toBe(1);
  });

  it('powiadamia subskrybentów o zmianie', () => {
    const m = utworzMagazyn(projektDemo(), zegar);
    let zmiany = 0;
    m.subscribe(() => zmiany++);
    m.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 100 });
    expect(zmiany).toBe(1);
  });

  it('domyślny zegar zapisuje aktualny czas', () => {
    const m = utworzMagazyn(projektDemo());
    m.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 100 });
    const czas = m.getState().historia.projekt.history[0]?.time ?? '';
    expect(Date.now() - Date.parse(czas)).toBeLessThan(5000);
  });
});
