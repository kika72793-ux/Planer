import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { polozeniePunktu, type Wielokat } from '@/geometria/wielokat';
import { dopasuj, ekranNaSwiat, swiatNaEkran } from '@/widok2d/kamera';
import { katyNaroznikow, ODSUNIECIE_WYMIARU, wymiaryBokow } from '@/widok2d/wymiary';

const R = { szerokosc: 800, wysokosc: 600 };
const DEMO: Wielokat = [
  [0, 0],
  [20_800, 0],
  [20_800, 48_100],
  [0, 48_100],
];
const L: Wielokat = [
  [0, 0],
  [20_000, 0],
  [20_000, 10_000],
  [10_000, 10_000],
  [10_000, 30_000],
  [0, 30_000],
];
const KAMERA = dopasuj({ min: [0, 0], max: [20_800, 48_100] }, R);

describe('wymiaryBokow', () => {
  it('działka demo: etykiety z dokładnością 0,01 m', () => {
    expect(wymiaryBokow(DEMO, KAMERA, R).map((w) => w.etykieta)).toEqual([
      '20,80 m',
      '48,10 m',
      '20,80 m',
      '48,10 m',
    ]);
  });

  it('bok ukośny: długość z Pitagorasa, zaokrąglona do 1 cm', () => {
    const trojkat: Wielokat = [
      [0, 0],
      [3001, 0],
      [0, 4002],
    ];
    const [, przeciwprostokatna] = wymiaryBokow(trojkat, KAMERA, R);
    expect(przeciwprostokatna?.dlugosc).toBeCloseTo(Math.hypot(3001, 4002), 9);
    expect(przeciwprostokatna?.etykieta).toBe('5,00 m');
  });

  it.each([
    ['przeciwnie do zegara', DEMO],
    ['zgodnie z zegarem', [...DEMO].reverse()],
  ])('linie wymiarowe leżą na zewnątrz działki (%s)', (_, w) => {
    for (const wymiar of wymiaryBokow(w, KAMERA, R)) {
      const swiat = ekranNaSwiat(KAMERA, R, wymiar.srodek);
      expect(polozeniePunktu(swiat, w)).toBe('na-zewnatrz');
    }
  });

  it('linia wymiarowa jest równoległa do boku, w stałej odległości na ekranie', () => {
    const [dol] = wymiaryBokow(DEMO, KAMERA, R);
    const [, yBoku] = swiatNaEkran(KAMERA, R, [0, 0]);
    expect(dol?.od[1]).toBeCloseTo(yBoku + ODSUNIECIE_WYMIARU, 9);
    expect(dol?.do[1]).toBeCloseTo(yBoku + ODSUNIECIE_WYMIARU, 9);
  });

  it('tekst nigdy do góry nogami: obrót w (−90°, 90°]', () => {
    const osmiokat: Punkt[] = Array.from({ length: 8 }, (_, i) => [
      Math.round(10_000 * Math.cos((i * Math.PI) / 4)),
      Math.round(10_000 * Math.sin((i * Math.PI) / 4)),
    ]);
    for (const w of [osmiokat, [...osmiokat].reverse()]) {
      for (const { obrot } of wymiaryBokow(w, KAMERA, R)) {
        expect(obrot).toBeGreaterThan(-90);
        expect(obrot).toBeLessThanOrEqual(90);
      }
    }
  });

  it('etykieta ukryta, gdy bok na ekranie jest krótszy niż tekst', () => {
    const daleko = { ...KAMERA, skala: KAMERA.skala / 20 };
    expect(wymiaryBokow(DEMO, KAMERA, R).every((w) => w.widoczna)).toBe(true);
    expect(wymiaryBokow(DEMO, daleko, R).some((w) => w.widoczna)).toBe(false);
  });
});

describe('katyNaroznikow', () => {
  it('prostokąt: 90° w każdym narożniku, opis wewnątrz działki', () => {
    const katy = katyNaroznikow(DEMO, KAMERA, R);
    expect(katy.map((k) => k.etykieta)).toEqual(['90°', '90°', '90°', '90°']);
    for (const k of katy) {
      expect(polozeniePunktu(ekranNaSwiat(KAMERA, R, k.pozycja), DEMO)).toBe('wewnatrz');
    }
  });

  it('opis kąta ukryty, gdy sąsiedni bok na ekranie jest za krótki', () => {
    const daleko = { ...KAMERA, skala: KAMERA.skala / 20 };
    expect(katyNaroznikow(DEMO, KAMERA, R).every((k) => k.widoczna)).toBe(true);
    expect(katyNaroznikow(DEMO, daleko, R).some((k) => k.widoczna)).toBe(false);
  });

  it('L i odwrócone L: kąt wklęsły 270°, wszystkie opisy wewnątrz', () => {
    const k = dopasuj({ min: [0, 0], max: [20_000, 30_000] }, R);
    for (const w of [L, [...L].reverse()]) {
      const katy = katyNaroznikow(w, k, R);
      expect(katy.map((x) => x.etykieta).sort()).toEqual([
        '270°',
        '90°',
        '90°',
        '90°',
        '90°',
        '90°',
      ]);
      for (const x of katy) {
        expect(polozeniePunktu(ekranNaSwiat(k, R, x.pozycja), w)).toBe('wewnatrz');
      }
    }
  });

  it('wierzchołek współliniowy: 180°, opis wewnątrz', () => {
    const w: Wielokat = [[0, 0], [10_400, 0], ...DEMO.slice(1)];
    const katy = katyNaroznikow(w, KAMERA, R);
    expect(katy[1]?.etykieta).toBe('180°');
    expect(polozeniePunktu(ekranNaSwiat(KAMERA, R, katy[1]?.pozycja ?? [0, 0]), w)).toBe(
      'wewnatrz',
    );
  });
});
