import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { czyWolne } from '@/geometria/kolizje';
import type { Punkt } from '@/geometria/odcinki';
import type { Projekt } from '@/projekt/schemat';
import { PROMIEN_PIESZEGO } from '@/scena3d/przeszkody';
import { indeksSpaceru, startPieszego } from '@/scena3d/spacer';
import { wczytajTekst } from '@/zapis/plik';

/*
 * E3-04: wzorce `spacer-*` — start pieszego i osiągalność celów policzone z oczekiwań
 * zapisanych ręcznie w `.oczekiwane.json` (pole `spacer`). Osiągalność: przeszukiwanie siatki
 * 100 mm zakotwiczonej w punkcie startu (cele są jej wielokrotnościami), ruch w 4 kierunkach
 * po punktach, w których koło o promieniu pieszego jest wolne. Drzwi 800 mm mają 300 mm
 * zapasu, więc siatka 100 mm niczego nie zawęża do progu 500 mm.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const KROK = 100;

interface Oczekiwania {
  spacer: {
    start: { pozycjaMm: Punkt; odchylenieStopnie: number };
    cele: { nazwa: string; punktMm: Punkt; osiagalny: boolean }[];
  };
}

const nazwy = readdirSync(KATALOG)
  .filter((p) => p.startsWith('spacer-') && p.endsWith('.planer.json'))
  .map((p) => p.replace('.planer.json', ''));

function wczytaj(nazwa: string): { projekt: Projekt; oczekiwania: Oczekiwania } {
  const w = wczytajTekst(readFileSync(`${KATALOG}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  const oczekiwania = JSON.parse(
    readFileSync(`${KATALOG}${nazwa}.oczekiwane.json`, 'utf8'),
  ) as Oczekiwania;
  return { projekt: w.wartosc.projekt, oczekiwania };
}

/** Zbiór osiągalnych węzłów siatki (klucze „i,j” względem startu). */
function osiagalne(projekt: Projekt, start: Punkt): Set<string> {
  const indeks = indeksSpaceru(projekt);
  const ids = projekt.site.boundary.map((p) => p[0]);
  const idy = projekt.site.boundary.map((p) => p[1]);
  const [iMin, iMax] = [
    Math.floor((Math.min(...ids) - start[0]) / KROK),
    Math.ceil((Math.max(...ids) - start[0]) / KROK),
  ];
  const [jMin, jMax] = [
    Math.floor((Math.min(...idy) - start[1]) / KROK),
    Math.ceil((Math.max(...idy) - start[1]) / KROK),
  ];
  const odwiedzone = new Set<string>(['0,0']);
  const stos: [number, number][] = [[0, 0]];
  while (stos.length > 0) {
    const [i, j] = stos.pop() as [number, number];
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const [a, b] = [i + di, j + dj];
      const klucz = `${a},${b}`;
      if (a < iMin || a > iMax || b < jMin || b > jMax || odwiedzone.has(klucz)) continue;
      if (!czyWolne(indeks, [start[0] + a * KROK, start[1] + b * KROK], PROMIEN_PIESZEGO)) continue;
      odwiedzone.add(klucz);
      stos.push([a, b]);
    }
  }
  return odwiedzone;
}

describe('wzorce spacer-*: start i osiągalność celów', () => {
  it('są wzorce w pięciu przypadkach z planu E3-04', () => {
    expect(nazwy.sort()).toEqual([
      'spacer-dom-drzwi-800-i-okno',
      'spacer-drzwi-w-narozniku',
      'spacer-garaz-z-drzwiami',
      'spacer-ogrodzenie-zamknieta-brama-i-furtka',
      'spacer-taras-90-i-250',
    ]);
  });

  describe.each(nazwy)('%s', (nazwa) => {
    const { projekt, oczekiwania } = wczytaj(nazwa);
    const { start, cele } = oczekiwania.spacer;

    it('start pieszego zgodny z oczekiwanym', () => {
      const wynik = startPieszego(projekt, indeksSpaceru(projekt));
      if (!wynik.ok) throw new Error(wynik.blad);
      expect(wynik.wartosc.pozycja[0]).toBeCloseTo(start.pozycjaMm[0], 6);
      expect(wynik.wartosc.pozycja[1]).toBeCloseTo(start.pozycjaMm[1], 6);
      expect((wynik.wartosc.odchylenie * 180) / Math.PI).toBeCloseTo(start.odchylenieStopnie, 6);
    });

    it('wzorzec opisuje cele osiągalne i nieosiągalne', () => {
      expect(cele.some((c) => c.osiagalny)).toBe(true);
      expect(cele.some((c) => !c.osiagalny)).toBe(true);
    });

    it.each(cele.map((c) => [c.nazwa, c] as const))('cel %s', (_, cel) => {
      const zasieg = osiagalne(projekt, start.pozycjaMm);
      const [i, j] = [
        (cel.punktMm[0] - start.pozycjaMm[0]) / KROK,
        (cel.punktMm[1] - start.pozycjaMm[1]) / KROK,
      ];
      expect(Number.isInteger(i) && Number.isInteger(j), 'cel leży na siatce').toBe(true);
      expect(zasieg.has(`${i},${j}`)).toBe(cel.osiagalny);
    });
  });
});
