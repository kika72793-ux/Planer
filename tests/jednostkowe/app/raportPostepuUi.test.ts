import { describe, expect, it } from 'vitest';
import type { GaleriaEtapu, Zdjecie } from '@/budowa/model3dWCzasie';
import {
  MAKS_ZDJEC,
  ostrzezeniaRaportu,
  wymiaryMiniatury,
  zdjeciaRaportu,
} from '@/app/raportPostepuUi';
import { MAKS_ZDJEC_RAPORTU } from '@/widok2d/raportPostepuPdf';

const z = (id: string): Zdjecie => ({ id, data: null, zrodlo: 'punkt', zrodloId: 'p' });
const g = (przed: string[], po: string[]): GaleriaEtapu => ({
  przed: przed.map(z),
  po: po.map(z),
});

describe('zdjeciaRaportu (E22-08d)', () => {
  const galerie = { a: g(['1', '2'], ['3']), b: g([], ['4', '1']), c: g(['5'], []) };

  it('limit okna jest równy limitowi PDF', () => {
    expect(MAKS_ZDJEC).toBe(MAKS_ZDJEC_RAPORTU);
  });

  it('kolejność: etapy w podanej kolejności, przed przed po; id bez powtórzeń', () => {
    const w = zdjeciaRaportu(galerie, ['b', 'a']);
    expect(w.idy).toEqual(['4', '1', '2', '3']);
    expect(w.zdjec).toBe(5);
    expect(w.pominiete).toBe(0);
  });

  it('limit liczy wystąpienia i podaje pominięte', () => {
    const w = zdjeciaRaportu(galerie, ['a', 'b', 'c'], 4);
    expect(w.idy).toEqual(['1', '2', '3', '4']);
    expect(w.zdjec).toBe(4);
    expect(w.pominiete).toBe(2);
  });

  it('nieznany etap i pusty wybór', () => {
    expect(zdjeciaRaportu(galerie, ['x'])).toEqual({ idy: [], zdjec: 0, pominiete: 0 });
    expect(zdjeciaRaportu(galerie, [])).toEqual({ idy: [], zdjec: 0, pominiete: 0 });
  });
});

describe('wymiaryMiniatury', () => {
  it('zmniejsza dłuższy bok i nie powiększa', () => {
    expect(wymiaryMiniatury(3000, 2000, 640)).toEqual({ szer: 640, wys: 427 });
    expect(wymiaryMiniatury(300, 200, 640)).toEqual({ szer: 300, wys: 200 });
    expect(wymiaryMiniatury(1, 5000, 640)).toEqual({ szer: 1, wys: 640 });
  });
});

describe('ostrzezeniaRaportu', () => {
  it('rodzina bez zdjęć i bez zgody — bez ostrzeżeń', () => {
    expect(ostrzezeniaRaportu({ wersja: 'dla-rodziny', zgodaNaDane: false, zdjec: 0 })).toEqual([]);
  });

  it('zdjęcia, zgoda i kwoty dają osobne ostrzeżenia', () => {
    const w = ostrzezeniaRaportu({ wersja: 'dla-banku', zgodaNaDane: true, zdjec: 3 });
    expect(w).toHaveLength(3);
    expect(w[0]).toContain('Zdjęcia z budowy (3)');
    expect(w[1]).toContain('adres');
    expect(w[2]).toContain('finansowe');
  });
});
