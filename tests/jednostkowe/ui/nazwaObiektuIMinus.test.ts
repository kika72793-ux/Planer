import { describe, expect, it } from 'vitest';
import { zMinusem } from '@/ui/minus';
import { nazwaElementu, nazwaObiektu } from '@/widok2d/zgodnosc';
import { parsujDlugosc } from '@/wspolne/jednostki';
import { formatujKwote } from '@/koszty/kwoty';
import { formatujM } from '@/wspolne/jednostki';

describe('zMinusem (E23-14)', () => {
  it('zamienia znak przed cyfrą na początku i po spacji, nawiasie, średniku', () => {
    expect(zMinusem('-3,50 m')).toBe('−3,50 m');
    expect(zMinusem(formatujM(-3500))).toBe('−3,50 m');
    expect(zMinusem(formatujKwote(-12345))).toBe('−123,45 zł');
    expect(zMinusem('od -1,00 m do (-2,00 m; -3,00 m)')).toBe('od −1,00 m do (−2,00 m; −3,00 m)');
  });
  it('nie rusza myślników w słowach, zakresach i dodatnich liczb', () => {
    expect(zMinusem('dom-1 i 5-6 oraz 4,00 m')).toBe('dom-1 i 5-6 oraz 4,00 m');
    expect(zMinusem('wiele - mało')).toBe('wiele - mało');
  });
  it('pola edycji przyjmują zwykły minus (dane bez zmian)', () => {
    expect(parsujDlugosc('-3,5')).toEqual({ ok: true, wartosc: -3500 });
  });
});

describe('nazwy obiektów dla ludzi (E23-26)', () => {
  const obiekty = [
    { id: 'dom-1', type: 'house' },
    { id: 'garaz-1', type: 'garage' },
    { id: 'garaz-2', type: 'garage' },
  ] as const;
  it('numer tylko przy kilku obiektach tego rodzaju', () => {
    expect(nazwaObiektu(obiekty, 'dom-1')).toBe('dom');
    expect(nazwaObiektu(obiekty, 'garaz-2')).toBe('garaż 2');
    expect(nazwaObiektu(obiekty, 'nieznany')).toBe('nieznany');
  });
  it('element: ściana od 1, reszta bez przedrostka obiektu', () => {
    expect(nazwaElementu('dom-1', 'dom-1/2')).toBe('ściana 3');
    expect(nazwaElementu('dom-1', 'dom-1/okap')).toBe('okap');
    expect(nazwaElementu('dom-1', 'inny')).toBe('inny');
  });
});
