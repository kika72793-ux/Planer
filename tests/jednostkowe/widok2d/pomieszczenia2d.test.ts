import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Projekt } from '@/projekt/schemat';
import { pokojeWidoku } from '@/widok2d/pokojeWidoku';
import {
  maPodzialPomieszczen,
  pokojPodPunktem,
  tenSamPokoj,
  WYPELNIENIA_POKOI,
} from '@/widok2d/pomieszczenia2d';
import { wczytajTekst } from '@/zapis/plik';

// E13-02c: pomieszczenia w rzucie 2D — wielokąty w układzie działki, wybór pokoju, kiedy liczyć.

const wzorzec = (nazwa: string): Projekt => {
  const w = wczytajTekst(
    readFileSync(new URL(`../../wzorcowe/${nazwa}.planer.json`, import.meta.url), 'utf8'),
  );
  if (!w.ok) throw new Error(nazwa);
  return w.wartosc.projekt;
};
const trzy = wzorzec('pomieszczenia-prostokat-3-pokoje');
const bez = wzorzec('pomieszczenia-prostokat-bez-scian');

describe('pokojeWidoku', () => {
  it('trzy pokoje domu na parterze, pola jak we wzorcu, współrzędne działki', () => {
    const p = pokojeWidoku(trzy, null);
    expect(p.map((k) => k.poleMm2)).toEqual([25_560_000, 19_425_000, 19_425_000]);
    expect(p.every((k) => k.domId === 'dom-1' && k.floorId === 'dom-1-parter')).toBe(true);
    // Dom stoi w (5000, 10000): wnętrze x 5400…14600, y 10400…17600.
    const xs = p.flatMap((k) => k.wielokat.map((w) => w[0]));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([5400, 14_600]);
    expect(p[0]?.wypelnienie).toBe(WYPELNIENIA_POKOI.brak);
  });
  it('wybór pokoju po punkcie: lewy pokój, ściana (pas) i punkt poza domem', () => {
    const p = pokojeWidoku(trzy, null);
    expect(pokojPodPunktem(p, [7000, 14_000])?.poleMm2).toBe(25_560_000);
    expect(pokojPodPunktem(p, [14_000, 11_000])?.poleMm2).toBe(19_425_000);
    expect(pokojPodPunktem(p, [9000, 14_000])).toBeNull();
    expect(pokojPodPunktem(p, [100, 100])).toBeNull();
  });
  it('tenSamPokoj porównuje dom, kondygnację i klucz', () => {
    const k = pokojeWidoku(trzy, null)[0];
    if (!k) throw new Error('brak pokoju');
    expect(tenSamPokoj({ domId: k.domId, floorId: k.floorId, klucz: k.klucz }, k)).toBe(true);
    expect(tenSamPokoj({ domId: k.domId, floorId: 'inna', klucz: k.klucz }, k)).toBe(false);
    expect(tenSamPokoj(null, k)).toBe(false);
  });
});

describe('maPodzialPomieszczen', () => {
  it('dom bez ścian działowych i nadpisań — nie liczymy; ze ścianą — tak', () => {
    expect(maPodzialPomieszczen(bez)).toBe(false);
    expect(maPodzialPomieszczen(trzy)).toBe(true);
  });
});
