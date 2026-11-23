import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  danePrzyFunkcji,
  FUNKCJE,
  KLUCZ_FUNKCJI,
  preferencjaZestawu,
  przelaczFunkcje,
  wczytajPreferencje,
  wylaczoneRazem,
  zapiszPreferencje,
  ZESTAWY,
  zestawZapisany,
} from '@/app/funkcjeZestawy';
import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';

const NOWE_PROSTY = [
  'energia',
  'przerwy',
  'finanse-budowy',
  'zmiany',
  'protokoly',
  'wpisy-kierownika',
  'wskazniki',
  'eksport-cad',
  'rysunek-pro',
  'warianty',
];

/** E21-01b (ADR-049 p. 5–6): tabela zestawów i zależność ceny → kosztorys. */
describe('zestawy funkcji', () => {
  it('„Prosty” chowa ceny, „Pełny” nic, „Ekspert” asystenta i podpowiedzi + zdjęcie przed zakryciem', () => {
    expect(preferencjaZestawu('prosty')).toEqual({
      z: 'prosty',
      wyl: ['ceny', ...NOWE_PROSTY],
      p: 'prosty',
      zz: false,
    });
    expect(preferencjaZestawu('pelny')).toEqual({
      z: 'pelny',
      wyl: ['energia'],
      p: 'pelny',
      zz: false,
    });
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
    expect(przelaczFunkcje([], 'kosztorys', false)).toContain('ceny');
    expect(przelaczFunkcje(['kosztorys', 'ceny'], 'kosztorys', true)).toEqual(['ceny']);
    expect(przelaczFunkcje(['meble'], 'meble', true)).toEqual([]);
  });

  it('E22-00b: wyłączenie kosztorysu wyłącza też finanse-budowy, zmiany, wskazniki (i ceny)', () => {
    expect(przelaczFunkcje([], 'kosztorys', false)).toEqual([
      'kosztorys',
      'ceny',
      'finanse-budowy',
      'zmiany',
      'wskazniki',
    ]);
    expect(wylaczoneRazem(['ceny'], 'kosztorys').map((f) => f.id)).toEqual([
      'finanse-budowy',
      'zmiany',
      'wskazniki',
    ]);
    expect(przelaczFunkcje([], 'plan-budowy', false)).toEqual([
      'plan-budowy',
      'przerwy',
      'wpisy-kierownika',
    ]);
    expect(przelaczFunkcje([], 'listy', false)).toEqual(['listy', 'protokoly']);
    expect(przelaczFunkcje([], 'energia', false)).toEqual(['energia']);
  });

  it('E22-00b: 11 nowych funkcji z zależnościami z planu, Ekspert włącza wszystkie', () => {
    const wymaga = Object.fromEntries(FUNKCJE.map((f) => [f.id, f.wymaga]));
    expect(FUNKCJE).toHaveLength(21);
    expect(wymaga).toMatchObject({
      'finanse-budowy': 'kosztorys',
      zmiany: 'kosztorys',
      wskazniki: 'kosztorys',
      przerwy: 'plan-budowy',
      'wpisy-kierownika': 'plan-budowy',
      protokoly: 'listy',
      energia: undefined,
    });
    expect(preferencjaZestawu('ekspert').wyl).toEqual(['asystent', 'podpowiedzi']);
    expect(preferencjaZestawu('prosty').wyl).not.toContain('raport-postepu');
  });

  it('E22-00b: wczytajPreferencje — bez f domyślne zestawu, z f: 2 tylko wyl, bez duplikatów', () => {
    const magazyn = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => magazyn.get(k) ?? null,
      setItem: (k: string, v: string) => void magazyn.set(k, v),
    });
    const wczytaj = (json: string | null) => {
      if (json === null) magazyn.delete(KLUCZ_FUNKCJI);
      else magazyn.set(KLUCZ_FUNKCJI, json);
      return wczytajPreferencje().wyl;
    };
    expect(wczytaj('{"v":1,"z":"prosty","wyl":["ceny","energia"]}')).toEqual([
      'ceny',
      'energia',
      ...NOWE_PROSTY.filter((id) => id !== 'energia'),
    ]);
    expect(wczytaj('{"v":1,"z":"wlasny","wyl":["meble"]}')).toEqual(['meble', 'energia']);
    expect(wczytaj('{"v":1,"z":"ekspert","wyl":["asystent"]}')).toEqual(['asystent']);
    expect(wczytaj('{"v":1,"f":2,"z":"prosty","wyl":["ceny"]}')).toEqual(['ceny']);
    expect(wczytaj('{"v":1,"f":9,"z":"pelny","wyl":[]}')).toEqual(['energia']);
    expect(wczytaj(null)).toEqual(['energia']);
    zapiszPreferencje(preferencjaZestawu('pelny'));
    expect(JSON.parse(magazyn.get(KLUCZ_FUNKCJI) ?? '')).toMatchObject({ v: 1, f: 2 });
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
  it('E22-00b: plakietki dla pól schematu 19', () => {
    const p = projektDemo();
    expect(danePrzyFunkcji('finanse-budowy', p)).toBeNull();
    const z = {
      ...p,
      costs: {
        items: [],
        expenses: [],
        tranches: [{ id: 't1' }],
        loan: { id: 'k' },
        changes: [{ id: 'z1' }],
      },
      construction: { steps: {}, journal: [], gaps: { a: { days: 2 } }, weatherReserve: 5 },
      checks: { state: { a: { protocols: [{ id: 'x' }, { id: 'y' }] } }, custom: [] },
      energy: { partitions: [{ id: 'p' }] },
    } as unknown as Projekt;
    expect(danePrzyFunkcji('finanse-budowy', z)).toBe('2 wpisy (transze i kredyt)');
    expect(danePrzyFunkcji('zmiany', z)).toBe('1 wpis (zmiany zakresu)');
    expect(danePrzyFunkcji('przerwy', z)).toBe('2 wpisy (przerwy i rezerwa pogodowa)');
    expect(danePrzyFunkcji('protokoly', z)).toBe('2 wpisy (protokoły)');
    expect(danePrzyFunkcji('energia', z)).toBe('1 przegroda');
    expect(danePrzyFunkcji('raport-postepu', z)).toBeNull();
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
