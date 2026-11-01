import { describe, expect, it } from 'vitest';
import { decyzja, listaPrecache, PLIKI_PUBLICZNE, wersjaPrecache } from '../../../sw/logika.js';

describe('listaPrecache', () => {
  const pliki = [
    { nazwa: 'index.html', rozmiar: 0, dynamiczny: false },
    { nazwa: 'assets/index-a.js', rozmiar: 366_000, dynamiczny: false },
    { nazwa: 'assets/index-a.js.map', rozmiar: 0, dynamiczny: false },
    { nazwa: 'assets/index-b.css', rozmiar: 0, dynamiczny: false },
    { nazwa: 'assets/roboto-latin-400-normal-c.woff', rozmiar: 0, dynamiczny: false },
    { nazwa: 'assets/Scena3D-d.js', rozmiar: 1_000_000, dynamiczny: true },
    { nazwa: 'assets/Panel-e.js', rozmiar: 12_000, dynamiczny: true },
  ];
  it('bierze powłokę i małe kawałki, pomija mapy i duże kawałki na żądanie', () => {
    const l = listaPrecache(pliki);
    expect(l).toContain('/index.html');
    expect(l).toContain('/assets/index-a.js');
    expect(l).toContain('/assets/Panel-e.js');
    expect(l).toContain('/assets/roboto-latin-400-normal-c.woff');
    expect(l).not.toContain('/assets/index-a.js.map');
    expect(l).not.toContain('/assets/Scena3D-d.js');
    for (const p of PLIKI_PUBLICZNE) expect(l).toContain(p);
  });
  it('wersja zależy od listy', () => {
    const a = listaPrecache(pliki);
    expect(wersjaPrecache(a)).toBe(wersjaPrecache([...a]));
    expect(wersjaPrecache(a)).not.toBe(wersjaPrecache([...a, '/x.js']));
  });
});

describe('decyzja', () => {
  const baza = {
    sciezka: '/',
    wlasnyOrigin: true,
    metoda: 'GET',
    nawigacja: false,
    precache: new Set(['/assets/a.js']),
  };
  it.each([
    [{ sciezka: '/api/uldk' }, 'siec'],
    [{ sciezka: '/assets/a.js', metoda: 'POST' }, 'siec'],
    [{ sciezka: '/assets/a.js', wlasnyOrigin: false }, 'siec'],
    [{ sciezka: '/', nawigacja: true }, 'nawigacja'],
    [{ sciezka: '/assets/a.js' }, 'cache-pierwszy'],
    [{ sciezka: '/assets/Scena3D-x.js' }, 'runtime'],
    [{ sciezka: '/inne' }, 'siec'],
  ])('%j -> %s', (z, wynik) => {
    expect(decyzja({ ...baza, ...z })).toBe(wynik);
  });
});
