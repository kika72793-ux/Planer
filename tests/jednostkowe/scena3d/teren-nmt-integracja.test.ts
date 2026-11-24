import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { utworzSiatke, type BlokWysokosci } from '@/gis/nmt';
import { obiektDomyslny } from '@/projekt/domyslne';
import { srodekObiektu, type ObiektTypu } from '@/projekt/obiekty';
import { instancjeZieleni } from '@/scena3d/instancje';
import { POZIOMY_JAKOSCI } from '@/scena3d/jakosc';
import { siatkaObiektu } from '@/scena3d/modele';
import { KROK_SYMULACJI, kameraPieszego, WYSOKOSC_OCZU, type StanPieszego } from '@/scena3d/spacer';
import { siatkaTerenu, siatkaZBloku, tenSamTeren, zbudujTeren } from '@/scena3d/terenNmt';
import { punktZeSceny, srodekSceny } from '@/scena3d/uklad';
import { obiekt } from './pomocnicze-modele';

const ORIGIN: [number, number] = [500_000_000, 400_000_000];
const GRANICA: [number, number][] = [
  [0, 0],
  [30_000, 0],
  [30_000, 20_000],
  [0, 20_000],
];
const SITE = { boundary: GRANICA, origin2180: ORIGIN };
const SRODEK = srodekSceny(GRANICA);

function blok(f: (x: number, y: number) => number, kolumny = 71, wiersze = 61): BlokWysokosci {
  const h: number[] = [];
  for (let j = 0; j < wiersze; j++)
    for (let i = 0; i < kolumny; i++) h.push(Math.round(f(-20_000 + i * 1000, -20_000 + j * 1000)));
  return { e0Mm: ORIGIN[0] - 20_000, n0Mm: ORIGIN[1] - 20_000, krokMm: 1000, kolumny, wiersze, h };
}
const stok = (x: number): number => 100_000 + 0.05 * x;

function teren(obiekty: ReturnType<typeof obiekt>[] = []) {
  const siatka = siatkaZBloku(blok(stok));
  if (!siatka) throw new Error('brak siatki');
  const t = zbudujTeren({ siatka, site: SITE, obiekty });
  if (!t) throw new Error('brak terenu');
  return t;
}

describe('jakość: pole terenNmt', () => {
  it('każdy poziom ma budżet trójkątów, malejący z jakością; 0 byłoby wyłącznikiem', () => {
    const budzety = POZIOMY_JAKOSCI.map((p) => p.terenNmt);
    expect(budzety.every((b) => Number.isInteger(b) && b >= 0)).toBe(true);
    expect([...budzety].sort((a, b) => b - a)).toEqual(budzety);
    expect(budzety[budzety.length - 1]).toBeGreaterThan(0);
  });
});

describe('siatkaZBloku i tenSamTeren', () => {
  it('blok bez danych albo niezgodny daje null', () => {
    expect(siatkaZBloku({ ...blok(stok, 3, 3), h: Array(9).fill(null) })).toBeNull();
    expect(siatkaZBloku({ ...blok(stok, 3, 3), h: [1, 2] })).toBeNull();
    expect(siatkaZBloku(blok(stok, 3, 3))?.kolumny).toBe(3);
  });

  it('ten sam teren — ta sama siatka i podłoża', () => {
    const a = teren();
    expect(tenSamTeren(null, null)).toBe(true);
    expect(tenSamTeren(a, null)).toBe(false);
    expect(tenSamTeren(a, zbudujTeren({ siatka: a.siatka, site: SITE, obiekty: [] }))).toBe(true);
    const dom = obiekt({
      ...obiektDomyslny('house', 'dom-1', [8_000, 6_000]),
      pos: [10_000, 5_000],
    });
    expect(tenSamTeren(a, zbudujTeren({ siatka: a.siatka, site: SITE, obiekty: [dom] }))).toBe(
      false,
    );
    const inna = { ...a.siatka };
    expect(tenSamTeren(a, zbudujTeren({ siatka: inna, site: SITE, obiekty: [] }))).toBe(false);
  });
});

describe('uklad: punktZeSceny', () => {
  it('odwraca punktNaScene w płaszczyźnie rzutu', () => {
    expect(punktZeSceny(1.5, -2.25, [100, 200])).toEqual([1600, 2450]);
    expect(punktZeSceny(0, 0, [0, 0])).toEqual([0, 0]);
  });
});

describe('spacer na terenie', () => {
  const t = teren();
  it('oko = teren + wysokość oka, kierunek patrzenia bez zmian', () => {
    for (const p of [
      [3_000, 4_000],
      [12_000, 9_000],
      [25_000, 15_000],
    ] as Punkt[]) {
      const stan: StanPieszego = { pozycja: p, odchylenie: 0, pochylenie: 0 };
      const plaska = kameraPieszego(stan, SRODEK);
      const k = kameraPieszego(stan, SRODEK, t.wysokosc);
      expect(plaska.pozycja[1]).toBeCloseTo(WYSOKOSC_OCZU / 1000, 9);
      expect(k.pozycja[1]).toBeCloseTo((t.wysokosc(p) + WYSOKOSC_OCZU) / 1000, 9);
      expect(k.cel[1] - k.pozycja[1]).toBeCloseTo(plaska.cel[1] - plaska.pozycja[1], 9);
      expect(k.pozycja[0]).toBe(plaska.pozycja[0]);
      expect(k.pozycja[2]).toBe(plaska.pozycja[2]);
    }
  });

  it('w górę stoku oko się podnosi zgodnie z wysokością terenu (5 %)', () => {
    const oko = (x: number) =>
      kameraPieszego({ pozycja: [x, 8_000], odchylenie: 0, pochylenie: 0 }, SRODEK, t.wysokosc)
        .pozycja[1] as number;
    expect(oko(20_000) - oko(10_000)).toBeCloseTo(0.5, 2);
    // teren zwraca się też w pętli kroków: stała liczba dostępna dla innych modułów
    expect(KROK_SYMULACJI).toBeGreaterThan(0);
  });
});

describe('obiekty na terenie', () => {
  it('drzewa i krzewy stoją na terenie w swoim punkcie (podstawa instancji = teren)', () => {
    const drzewo = obiekt({
      ...obiektDomyslny('tree', 'drzewo-1', [3_000, 3_000]),
      pos: [3_000, 3_000],
    }) as ObiektTypu<'tree'>;
    const krzew = obiekt({
      ...obiektDomyslny('shrub', 'krzew-1', [1_000, 1_000]),
      pos: [20_000, 3_000],
    });
    const t = teren([drzewo, krzew]);
    const plaskie = instancjeZieleni([drzewo, krzew], SRODEK);
    const naTerenie = instancjeZieleni([drzewo, krzew], SRODEK, t.wysokosc);
    const pien = (g: typeof plaskie) => g.find((x) => x.rodzaj === 'pien')?.instancje[0];
    const dy = (pien(naTerenie)?.przesuniecie[1] ?? 0) - (pien(plaskie)?.przesuniecie[1] ?? 0);
    expect(dy * 1000).toBeCloseTo(t.wysokosc(srodekObiektu(drzewo)), 6);
    const k = (g: typeof plaskie) => g.find((x) => x.rodzaj === 'krzew')?.instancje[0];
    expect(
      ((k(naTerenie)?.przesuniecie[1] ?? 0) - (k(plaskie)?.przesuniecie[1] ?? 0)) * 1000,
    ).toBeCloseTo(t.wysokosc(srodekObiektu(krzew as ObiektTypu<'shrub'>)), 6);
    // skala instancji bez zmian
    expect(pien(naTerenie)?.skala).toEqual(pien(plaskie)?.skala);
  });

  it('ogrodzenie: słupki i przęsła na terenie w każdym punkcie, bez terenu jak dotąd', () => {
    const plot = obiekt({
      ...obiektDomyslny('fence', 'plot-1', [0, 0]),
      points: [
        [2_000, 2_000],
        [22_000, 2_000],
      ],
    });
    const t = teren([plot]);
    const plaski = siatkaObiektu(plot, SRODEK);
    const naTerenie = siatkaObiektu(plot, SRODEK, undefined, { wysokoscTerenu: t.wysokosc });
    expect(naTerenie.pozycje.length).toBe(plaski.pozycje.length);
    let rozne = 0;
    for (let i = 0; i < plaski.pozycje.length; i += 3) {
      const x = (plaski.pozycje[i] as number) * 1000 + SRODEK[0];
      const y = SRODEK[1] - (plaski.pozycje[i + 2] as number) * 1000;
      const dy = ((naTerenie.pozycje[i + 1] as number) - (plaski.pozycje[i + 1] as number)) * 1000;
      expect(dy).toBeCloseTo(t.wysokosc([x, y]), 3);
      expect(naTerenie.pozycje[i]).toBe(plaski.pozycje[i]);
      if (Math.abs(dy) > 1) rozne++;
    }
    expect(rozne).toBeGreaterThan(0);
    expect(siatkaObiektu(plot, SRODEK, undefined, {}).pozycje).toEqual(plaski.pozycje);
  });
});

describe('wydajność siatki terenu', () => {
  it('siatka z 10 000 węzłów (krok 1 m) i domem mieści się w czasie (próg ≥ 2× pomiaru)', () => {
    const n = 100;
    const s = utworzSiatke({
      e0Mm: ORIGIN[0],
      n0Mm: ORIGIN[1],
      krokMm: 1000,
      kolumny: n,
      wiersze: n,
    });
    for (let i = 0; i < s.h.length; i++) {
      s.h[i] = 100_000 + (i % n) * 50;
      s.brak[i] = 0;
    }
    const granica: [number, number][] = [
      [20_000, 20_000],
      [80_000, 20_000],
      [80_000, 80_000],
      [20_000, 80_000],
    ];
    const dom = obiekt({
      ...obiektDomyslny('house', 'dom-1', [12_000, 10_000]),
      pos: [40_000, 40_000],
    });
    const t = zbudujTeren({
      siatka: s,
      site: { boundary: granica, origin2180: ORIGIN },
      obiekty: [dom],
    });
    if (!t) throw new Error('brak terenu');
    const srodek = srodekSceny(granica);
    const pomiary: number[] = [];
    let trojkaty = 0;
    for (let k = 0; k < 18; k++) {
      const a = performance.now();
      trojkaty = siatkaTerenu(t, srodek, granica, 24_000)?.trojkaty ?? 0;
      pomiary.push(performance.now() - a);
    }
    // rozgrzewka 3, najlepszy z 15; pomiar lokalny ≈ 14 ms, próg 3× z zapasem na wolne maszyny CI
    expect(Math.min(...pomiary.slice(3))).toBeLessThan(60);
    expect(trojkaty).toBeGreaterThan(19_000);
    expect(trojkaty).toBeLessThan(24_000 * 1.35);
  });
});
