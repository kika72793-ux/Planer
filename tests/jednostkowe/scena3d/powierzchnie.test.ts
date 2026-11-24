import { describe, expect, it } from 'vitest';
import { KOLORY, KOLORY_LINIOWE } from '@/scena3d/materialy';
import {
  emisjaRodzaju,
  indeksRodzaju,
  LICZBA_RODZAJOW,
  POWIERZCHNIA_KOLORU,
  powierzchniaKoloru,
  RODZAJE,
} from '@/scena3d/grafika/powierzchnie';
import { BARWA_SWIATLA_NOCNEGO } from '@/scena3d/grafika/materialPowierzchni';
import { generujTekstury } from '@/scena3d/grafika/tekstury';
import { BudowniczySiatki, pudelko } from '@/scena3d/siatka';
import { POZIOMY_JAKOSCI } from '@/scena3d/jakosc';

describe('powierzchnie (E9-01)', () => {
  it('każda nazwa koloru ma rodzaj powierzchni', () => {
    for (const nazwa of Object.keys(KOLORY) as (keyof typeof KOLORY)[]) {
      expect(POWIERZCHNIA_KOLORU[nazwa]).toBeDefined();
      const i = powierzchniaKoloru(nazwa);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(LICZBA_RODZAJOW);
    }
  });
  it('parametry PBR w zakresach, nazwy unikalne, neutralna pierwsza', () => {
    expect(RODZAJE[0].nazwa).toBe('neutralna');
    expect(new Set(RODZAJE.map((r) => r.nazwa)).size).toBe(RODZAJE.length);
    for (const r of RODZAJE) {
      expect(r.roughness).toBeGreaterThanOrEqual(0);
      expect(r.roughness).toBeLessThanOrEqual(1);
      expect(r.metalness).toBeGreaterThanOrEqual(0);
      expect(r.metalness).toBeLessThanOrEqual(1);
      expect(r.skalaM).toBeGreaterThan(0);
      expect(r.normalna).toBeGreaterThanOrEqual(0);
    }
  });
  it('siatka niesie indeks powierzchni wierzchołka wg koloru', () => {
    const b = new BudowniczySiatki(([x, y, h]) => [x, h, -y]);
    pudelko(
      b,
      'sciany',
      KOLORY_LINIOWE.dachowka,
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      0,
      1,
    );
    const s = b.zbuduj();
    expect(s.powierzchnie.length).toBe(s.pozycje.length / 3);
    expect(new Set(s.powierzchnie)).toEqual(new Set([powierzchniaKoloru('dachowka')]));
  });
  it('szczegóły architektury (E9-10): szkło świecące i lampa mają emisję, reszta nie; szkło ciemne = szkło', () => {
    const swiecace = RODZAJE.filter((r) => emisjaRodzaju(r) > 0).map((r) => r.nazwa);
    expect(swiecace).toEqual(['szklo-swiatlo', 'lampa']);
    expect(emisjaRodzaju(RODZAJE[indeksRodzaju('szklo')] as (typeof RODZAJE)[number])).toBe(0);
    // Szkło świecące zachowuje parametry PBR szkła (SSR odbija je tak samo, gdy nie świeci).
    const szklo = RODZAJE[indeksRodzaju('szklo')];
    const swiatlo = RODZAJE[indeksRodzaju('szklo-swiatlo')];
    expect(swiatlo?.roughness).toBe(szklo?.roughness);
    expect(swiatlo?.metalness).toBe(szklo?.metalness);
    expect(POWIERZCHNIA_KOLORU.szybaCiemna).toBe('szklo');
    expect(POWIERZCHNIA_KOLORU.lampa).toBe('lampa');
    expect(POWIERZCHNIA_KOLORU.parapet).toBe('blacha');
    expect(POWIERZCHNIA_KOLORU.rynna).toBe('blacha');
    expect(POWIERZCHNIA_KOLORU.komin).toBe('cegla');
    expect(POWIERZCHNIA_KOLORU.cokol).toBe('beton');
  });
  it('emisja nocna przekracza próg bloomu (luminancja > 1,5 liniowo, `PARAMETRY_BLOOM.prog`)', () => {
    const [r, g, b] = BARWA_SWIATLA_NOCNEGO;
    const luminancja = (rodzaj: 'szklo-swiatlo' | 'lampa') =>
      emisjaRodzaju(RODZAJE[indeksRodzaju(rodzaj)] as (typeof RODZAJE)[number]) *
      (0.2126 * r + 0.7152 * g + 0.0722 * b);
    expect(luminancja('szklo-swiatlo')).toBeGreaterThan(1.5);
    expect(luminancja('lampa')).toBeGreaterThan(luminancja('szklo-swiatlo'));
  });
  it('najniższy poziom jakości bez tekstur, najwyższy z normalną', () => {
    expect(POZIOMY_JAKOSCI[POZIOMY_JAKOSCI.length - 1]?.szczegol).toBe(0);
    expect(POZIOMY_JAKOSCI[0]?.szczegol).toBe(2);
  });
});

describe('generujTekstury', () => {
  const n = 32;
  const a = generujTekstury(1, n);
  it('rozmiar RGBA × warstwy', () => {
    expect(a.length).toBe(n * n * 4 * LICZBA_RODZAJOW);
  });
  it('jest deterministyczny i zależy od ziarna', () => {
    expect(generujTekstury(1, n)).toEqual(a);
    expect(generujTekstury(2, n)).not.toEqual(a);
  });
  it('szczegół ma średnią ≈ 0,5, a szkło/neutralna są płaskie', () => {
    RODZAJE.forEach((r, w) => {
      let suma = 0;
      for (let i = 0; i < n * n; i++) suma += a[(w * n * n + i) * 4] as number;
      const srednia = suma / (n * n) / 255;
      expect(Math.abs(srednia - 0.5)).toBeLessThan(0.05);
      if (['szklo', 'szklo-swiatlo', 'lampa', 'neutralna'].includes(r.nazwa)) {
        expect(a[w * n * n * 4]).toBe(a[(w * n * n + 7) * 4]);
      }
    });
  });
});

describe('rodzaje PBR mebli (E15-01c)', () => {
  it('stare indeksy bez zmian, nowe dopisane na końcu', () => {
    const nazwy = RODZAJE.map((r) => r.nazwa);
    expect(nazwy.slice(0, 13)).toEqual([
      'neutralna',
      'tynk',
      'cegla',
      'drewno',
      'dachowka',
      'blacha',
      'kostka',
      'beton',
      'trawa',
      'szklo',
      'metal',
      'szklo-swiatlo',
      'lampa',
    ]);
    expect(nazwy.slice(13)).toEqual(['tkanina', 'ceramika', 'lakier']);
    expect(indeksRodzaju('tkanina')).toBe(13);
    expect(indeksRodzaju('ceramika')).toBe(14);
    expect(indeksRodzaju('lakier')).toBe(15);
  });
  it('parametry PBR: tkanina matowa, ceramika i lakier połyskliwe, bez metalu i emisji', () => {
    const r = (n: 'tkanina' | 'ceramika' | 'lakier') =>
      RODZAJE[indeksRodzaju(n)] as (typeof RODZAJE)[number];
    expect(r('tkanina').roughness).toBeGreaterThan(0.9);
    expect(r('ceramika').roughness).toBeLessThan(0.3);
    expect(r('lakier').roughness).toBeLessThan(0.3);
    for (const n of ['tkanina', 'ceramika', 'lakier'] as const) {
      expect(r(n).metalness).toBe(0);
      expect(emisjaRodzaju(r(n))).toBe(0);
    }
  });
  it('tekstura nowych warstw jest deterministyczna i ma szczegół (tkanina)', () => {
    const a = generujTekstury(3, 32);
    expect(generujTekstury(3, 32)).toEqual(a);
    const warstwa = 32 * 32 * 4;
    const R = (n: 'tkanina' | 'ceramika') => {
      const w = a.subarray(indeksRodzaju(n) * warstwa, (indeksRodzaju(n) + 1) * warstwa);
      let min = 255;
      let max = 0;
      for (let i = 0; i < w.length; i += 4) {
        min = Math.min(min, w[i] as number);
        max = Math.max(max, w[i] as number);
      }
      return max - min;
    };
    expect(R('tkanina')).toBeGreaterThan(R('ceramika'));
  });
});
