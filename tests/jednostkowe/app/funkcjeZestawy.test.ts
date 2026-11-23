import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  danePrzyFunkcji,
  FUNKCJE,
  KLUCZ_FUNKCJI,
  preferencjaZestawu,
  przelaczFunkcje,
  zapiszPreferencje,
  ZESTAWY,
  zestawZapisany,
} from '@/app/funkcjeZestawy';
import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';

/** E21-01b (ADR-049 p. 5–6): tabela zestawów i zależność ceny → kosztorys. */
describe('zestawy funkcji', () => {
  it('„Prosty” chowa ceny, „Pełny” nic, „Ekspert” asystenta i podpowiedzi + zdjęcie przed zakryciem', () => {
    expect(preferencjaZestawu('prosty')).toEqual({
      z: 'prosty',
      wyl: ['ceny'],
      p: 'prosty',
      zz: false,
    });
    expect(preferencjaZestawu('pelny')).toEqual({ z: 'pelny', wyl: [], p: 'pelny', zz: false });
    expect(preferencjaZestawu('ekspert')).toEqual({
      z: 'ekspert',
      wyl: ['asystent', 'podpowiedzi'],
      p: 'ekspert',
      zz: true,
    });
  });

  it('zestawy wyłączają tylko znane funkcje', () => {
    const znane = new Set(FUNKCJE.map((f) => f.id));
    for (const z of ZESTAWY) for (const id of z.wyl) expect(znane.has(id)).toBe(true);
  });

  it('wyłączenie kosztorysu wyłącza ceny; włączenie kosztorysu ich nie włącza', () => {
    expect(przelaczFunkcje([], 'kosztorys', false)).toEqual(['kosztorys', 'ceny']);
    expect(przelaczFunkcje(['kosztorys', 'ceny'], 'kosztorys', true)).toEqual(['ceny']);
    expect(przelaczFunkcje(['meble'], 'meble', true)).toEqual([]);
  });
});

/** E21-08e: odmiana w plakietkach „są dane” i rozpoznanie zapisanej preferencji zestawu. */
describe('danePrzyFunkcji i zestawZapisany', () => {
  const zWpisami = (n: number): Projekt => {
    const p = projektDemo();
    return {
      ...p,
      checks: {
        state: Object.fromEntries(
          Array.from({ length: n }, (_, i) => [`p${i}`, { status: 'done' as const }]),
        ),
        custom: [],
      },
    } as Projekt;
  };
  it('odmienia po liczebniku: 1 punkt, 3 punkty, 5 punktów', () => {
    expect(danePrzyFunkcji('listy', zWpisami(1))).toBe('1 punkt z odhaczeniami');
    expect(danePrzyFunkcji('listy', zWpisami(3))).toBe('3 punkty z odhaczeniami');
    expect(danePrzyFunkcji('listy', zWpisami(5))).toBe('5 punktów z odhaczeniami');
    expect(danePrzyFunkcji('listy', zWpisami(12))).toBe('12 punktów z odhaczeniami');
  });
  it('zestawZapisany: false bez wpisu, true po zapisie preferencji', () => {
    const magazyn = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => magazyn.get(k) ?? null,
      setItem: (k: string, v: string) => void magazyn.set(k, v),
    });
    expect(zestawZapisany()).toBe(false);
    zapiszPreferencje(preferencjaZestawu('prosty'));
    expect(magazyn.has(KLUCZ_FUNKCJI)).toBe(true);
    expect(zestawZapisany()).toBe(true);
  });
  afterEach(() => vi.unstubAllGlobals());
});
