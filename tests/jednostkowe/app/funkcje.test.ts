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

  it('wyłącza tylko wymienione, nieznane id pomija', async () => {
    const { funkcjaWlaczona } = await wczytaj('{"v":1,"z":"wlasny","wyl":["meble","nie-ma"]}');
    expect(funkcjaWlaczona('meble')).toBe(false);
    expect(funkcjaWlaczona('gotowce')).toBe(true);
  });

  it('ustawWylaczone działa od razu i zachowuje resztę preferencji', async () => {
    const { funkcjaWlaczona, ustawWylaczone, zapisy } = await wczytaj(
      '{"v":1,"p":"ekspert","wyl":[]}',
    );
    ustawWylaczone(['asystent']);
    expect(funkcjaWlaczona('asystent')).toBe(false);
    expect(JSON.parse(zapisy[0]?.[1] ?? '')).toEqual({ v: 1, p: 'ekspert', wyl: ['asystent'] });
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
