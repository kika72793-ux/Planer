import { describe, expect, it } from 'vitest';
import {
  decyzja,
  doCachePoAktywacji,
  listaDocache,
  listaPrecache,
  PLIKI_PUBLICZNE,
  sumaBajtow,
  wersjaPrecache,
} from '../../../sw/logika.js';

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
    [{ sciezka: '/', nawigacja: true }, 'powloka'],
    [{ sciezka: '/index.html', nawigacja: true }, 'powloka'],
    [{ sciezka: '/o-planerze/', nawigacja: true }, 'nawigacja'],
    [{ sciezka: '/assets/a.js' }, 'cache-pierwszy'],
    [{ sciezka: '/assets/Scena3D-x.js' }, 'runtime'],
    [{ sciezka: '/inne' }, 'siec'],
  ])('%j -> %s', (z, wynik) => {
    expect(decyzja({ ...baza, ...z })).toBe(wynik);
  });
});

describe('listaDocache (E20-03b)', () => {
  const pliki = [
    { nazwa: 'index.html', rozmiar: 0, dynamiczny: false },
    { nazwa: 'assets/index-a.js', rozmiar: 366_000, dynamiczny: false, bajty: 366_000 },
    { nazwa: 'assets/Scena3D-d.js', rozmiar: 650_000, dynamiczny: true, bajty: 660_000 },
    { nazwa: 'assets/pdf-z.js', rozmiar: 1_100_000, dynamiczny: true, bajty: 1_130_000 },
    { nazwa: 'assets/pdf-w.js', rozmiar: 4_000, dynamiczny: true, bajty: 4_100 },
    { nazwa: 'assets/Scena3D-d.js.map', rozmiar: 0, dynamiczny: false, bajty: 9 },
    { nazwa: 'assets/poradniki-q.js', rozmiar: 400_000, dynamiczny: false, bajty: 410_000 },
    { nazwa: 'assets/Panel-e.js', rozmiar: 12_000, dynamiczny: true, bajty: 12_500 },
  ];
  it('zawiera 3D i PDF, nie zawiera index ani precache ani map', () => {
    const adresy = listaDocache(pliki).map((p) => p.adres);
    expect(adresy).toEqual(['/assets/Scena3D-d.js', '/assets/pdf-z.js']);
    const pre = listaPrecache(pliki);
    for (const a of adresy) expect(pre).not.toContain(a);
    expect(adresy.some((a) => a.includes('index'))).toBe(false);
  });
  it('dane leniwe spoza precache (duże, dynamiczne) trafiają na listę', () => {
    const l = listaDocache([
      { nazwa: 'assets/cennik-x.js', rozmiar: 350_000, dynamiczny: true, bajty: 20 },
      ...pliki,
    ]);
    expect(l.map((p) => p.adres)).toContain('/assets/cennik-x.js');
  });
  it('suma bajtów i deterministyczna kolejność', () => {
    const l = listaDocache(pliki);
    expect(sumaBajtow(l)).toBe(660_000 + 1_130_000);
    expect(listaDocache([...pliki].reverse())).toEqual(l);
  });
  it('bez /api/*, obcych originów i ścieżek bezwzględnych', () => {
    const l = listaDocache([
      { nazwa: 'api/uldk.js', rozmiar: 9e5, dynamiczny: true },
      { nazwa: 'https://obcy.example/x.js', rozmiar: 9e5, dynamiczny: true },
      { nazwa: '//obcy.example/y.js', rozmiar: 9e5, dynamiczny: true },
      { nazwa: 'assets/ok.js', rozmiar: 9e5, dynamiczny: true },
    ]);
    expect(l.map((p) => p.adres)).toEqual(['/assets/ok.js']);
  });
  it('docache po aktywacji tylko przy wyborze', () => {
    expect(doCachePoAktywacji(true)).toBe(true);
    for (const w of [false, undefined, null, 'true', 1]) expect(doCachePoAktywacji(w)).toBe(false);
  });
});
