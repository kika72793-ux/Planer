import { describe, expect, it } from 'vitest';
import { streszczenieRzutu } from '@/widok2d/streszczenie';
import type { Obiekt } from '@/projekt/schemat';

const granica: [number, number][] = [
  [0, 0],
  [20_000, 0],
  [20_000, 30_000],
  [0, 30_000],
];
const garaz = {
  id: 'g1',
  type: 'garage',
  pos: [5000, 6000],
  rot: 0,
  size: [6000, 4000],
} as unknown as Obiekt;

describe('streszczenieRzutu', () => {
  it('bez zaznaczenia: pole, liczba obiektów, brak zaznaczenia', () => {
    const t = streszczenieRzutu(granica, [garaz], null, null);
    expect(t).toBe(
      'Działka o powierzchni 600,00 m², 4 boki. Na rzucie: 1 obiekt. Nic nie jest zaznaczone.',
    );
  });
  it('zaznaczony obiekt: wymiary i najmniejsza odległość od granicy', () => {
    const t = streszczenieRzutu(granica, [garaz], 'g1', null);
    expect(t).toContain(
      'Zaznaczony: garaż, 6,00 m na 4,00 m, najmniejsza odległość od granicy 5,00 m.',
    );
  });
  it('liczba obiektów w odmianie', () => {
    expect(streszczenieRzutu(granica, [], null, null)).toContain('0 obiektów');
    expect(streszczenieRzutu(granica, [garaz, garaz, garaz], null, null)).toContain('3 obiekty');
  });
});
