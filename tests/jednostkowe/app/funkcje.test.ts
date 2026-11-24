import { afterEach, describe, expect, it, vi } from 'vitest';

/** E21-01a (ADR-049 p. 3–4): odczyt preferencji funkcji i koniunkcja z wyłącznikami wdrożenia. */

const KLUCZ = 'planer-dzialki:funkcje';

async function wczytaj(zawartosc: string | null | 'blad') {
  vi.resetModules();
  const zapisy: [string, string][] = [];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => {
      if (zawartosc === 'blad') throw new DOMException('odmowa', 'SecurityError');
      return k === KLUCZ ? zawartosc : null;
    },
    setItem: (k: string, v: string) => zapisy.push([k, v]),
  });
  const funkcje = await import('@/app/funkcje');
  return { ...funkcje, zapisy };
}

describe('odczyt preferencji funkcji', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['brak klucza', null],
    ['zły JSON', '{nie json'],
    ['nieznana wersja (v: 2)', '{"v":2,"wyl":["meble"]}'],
    ['wyl nie jest listą', '{"v":1,"wyl":"meble"}'],
    ['SecurityError', 'blad' as const],
  ])('%s → wszystko włączone', async (_n, zawartosc) => {
    const { funkcjaWlaczona } = await wczytaj(zawartosc);
    expect(funkcjaWlaczona('meble')).toBe(true);
    expect(funkcjaWlaczona('ceny')).toBe(true);
  });

  it.each([
    ['plan-budowy', ['przerwy', 'wpisy-kierownika']],
    ['kosztorys', ['ceny', 'finanse-budowy', 'zmiany', 'wskazniki']],
    ['listy', ['protokoly']],
  ])('preferencja sprzed etapu bez f: wyłączone „%s” wyłącza zależne', async (id, zalezne) => {
    const { funkcjaWlaczona } = await wczytaj(`{"v":1,"z":"wlasny","wyl":["${id}"]}`);
    for (const z of zalezne) expect(funkcjaWlaczona(z as never)).toBe(false);
    expect(funkcjaWlaczona('meble')).toBe(true);
  });

  it('tabela zależności zgadza się z `wymaga` w FUNKCJE', async () => {
    const { ZALEZNE } = await wczytaj(null);
    const { FUNKCJE } = await import('@/app/funkcjeZestawy');
    const z = FUNKCJE.filter((f) => f.wymaga).map((f) => [f.id, f.wymaga]);
    const lustro = ZALEZNE.split(',').flatMap((g) => {
      const [w, ...r] = g.split(' ');
      return r.map((f) => [f, w]);
    });
    expect(lustro.sort()).toEqual(z.sort());
  });

  it('wyłącza tylko wymienione, nieznane id pomija', async () => {
    const { funkcjaWlaczona } = await wczytaj('{"v":1,"z":"wlasny","wyl":["meble","nie-ma"]}');
    expect(funkcjaWlaczona('meble')).toBe(false);
    expect(funkcjaWlaczona('gotowce')).toBe(true);
  });

  it('zapiszPreferencje działa od razu i zapisuje f: 2 z resztą preferencji', async () => {
    const { funkcjaWlaczona, zapisy } = await wczytaj('{"v":1,"p":"ekspert","wyl":[]}');
    const { zapiszPreferencje } = await import('@/app/funkcjeZestawy');
    zapiszPreferencje({ z: 'wlasny', wyl: ['asystent'], p: 'ekspert', zz: false });
    expect(funkcjaWlaczona('asystent')).toBe(false);
    expect(JSON.parse(zapisy[0]?.[1] ?? '')).toEqual({
      v: 1,
      f: 2,
      z: 'wlasny',
      p: 'ekspert',
      wyl: ['asystent'],
      zz: false,
    });
  });
});

/** E22-00b (ADR-051 p. 11): domyślne wartości nowych funkcji, gdy preferencja nie ma `f: 2`. */
const NOWE = [
  'przerwy',
  'finanse-budowy',
  'zmiany',
  'protokoly',
  'wpisy-kierownika',
  'energia',
  'wskazniki',
  'raport-postepu',
  'eksport-cad',
  'rysunek-pro',
  'warianty',
] as const;
describe('nowe funkcje etapu 22 a preferencja bez f', () => {
  afterEach(() => vi.unstubAllGlobals());
  const wylaczone = async (zawartosc: string | null) => {
    const { funkcjaWlaczona } = await wczytaj(zawartosc);
    return NOWE.filter((id) => !funkcjaWlaczona(id));
  };

  it('z: prosty bez f → wszystkie poza raport-postepu wyłączone', async () => {
    expect(await wylaczone('{"v":1,"z":"prosty","wyl":["ceny"]}')).toEqual(
      NOWE.filter((id) => id !== 'raport-postepu'),
    );
  });
  it.each([
    ['z: pelny', '{"v":1,"z":"pelny","wyl":[]}'],
    ['z: wlasny', '{"v":1,"z":"wlasny","wyl":["meble"]}'],
    ['brak z', '{"v":1,"wyl":[]}'],
    ['brak klucza', null],
    ['wyl nie jest listą', '{"v":1,"z":"pelny","wyl":"meble"}'],
  ])('%s bez f → wyłączona tylko energia', async (_n, zawartosc) => {
    expect(await wylaczone(zawartosc)).toEqual(['energia']);
  });
  it('z: ekspert bez f → wszystkie włączone', async () => {
    expect(await wylaczone('{"v":1,"z":"ekspert","wyl":["asystent"]}')).toEqual([]);
  });
  it('f: 2 → tylko wyl, niezależnie od zestawu', async () => {
    expect(await wylaczone('{"v":1,"f":2,"z":"prosty","wyl":["ceny"]}')).toEqual([]);
    expect(await wylaczone('{"v":1,"f":2,"z":"pelny","wyl":["zmiany"]}')).toEqual(['zmiany']);
  });
  it('nieznane f → jak brak f', async () => {
    expect(await wylaczone('{"v":1,"f":3,"z":"pelny","wyl":[]}')).toEqual(['energia']);
    expect(await wylaczone('{"v":1,"f":"2","z":"prosty","wyl":[]}')).toHaveLength(10);
  });
});

describe('koniunkcja z wyłącznikami wdrożenia', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('preferencja wyłącza funkcję włączoną wdrożeniowo', async () => {
    await wczytaj('{"v":1,"wyl":["poradniki","asystent","podpowiedzi","gotowce","plan-budowy"]}');
    expect((await import('@/app/poradnikiFlaga')).poradnikiWlaczone()).toBe(false);
    expect((await import('@/app/asystentFlaga')).asystentWlaczony()).toBe(false);
    expect((await import('@/app/asystentFlaga')).pomocWlaczona()).toBe(false);
    expect((await import('@/app/gotowceFlaga')).gotowceWlaczone()).toBe(false);
    expect((await import('@/app/budowaFlaga')).budowaWlaczona()).toBe(false);
    expect((await import('@/app/kosztorysFlaga')).kosztorysWlaczony()).toBe(true);
  });

  it('wdrożenie false wygrywa z preferencją (geoportal w produkcji)', async () => {
    await wczytaj('{"v":1,"wyl":[]}');
    vi.stubGlobal('window', { location: { search: '?geoportal=0' } });
    expect((await import('@/app/geoportalFlaga')).geoportalWlaczony()).toBe(false);
  });

  it('ceny bez kosztorysu → wyłączone', async () => {
    await wczytaj('{"v":1,"wyl":["kosztorys"]}');
    expect((await import('@/app/cenyFlaga')).cenyWlaczone()).toBe(false);
    await wczytaj('{"v":1,"wyl":[]}');
    expect((await import('@/app/cenyFlaga')).cenyWlaczone()).toBe(true);
  });
});
