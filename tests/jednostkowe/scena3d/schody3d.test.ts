import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { pole } from '@/geometria/wielokat';
import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Projekt } from '@/projekt/schemat';
import { ARCHITEKTURA_BRAK } from '@/scena3d/jakosc';
import { siatkaObiektu } from '@/scena3d/modele';
import { przeszkodySpaceru } from '@/scena3d/przeszkody';
import { poleTrojkatow, trojkaty, obiekt, krawedzieOtwarte } from './pomocnicze-modele';
import { wczytajTekst } from '@/zapis/plik';
import { geometriaSchodow } from '@/wnetrza/schody';

/*
 * E13-03d: schody (bryły stopni), otwór w stropie = rzut schodów, skrzydła drzwi wg hinge/swing,
 * schody jako przeszkoda. Wzorce schody-* (oczekiwane wierzchołki stopni) i dom-3-kondygnacje.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const wczytaj = (nazwa: string): Projekt => {
  const w = wczytajTekst(readFileSync(`${KATALOG}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
};
const oczekiwane = (nazwa: string) =>
  JSON.parse(readFileSync(`${KATALOG}${nazwa}.oczekiwane.json`, 'utf8')) as {
    schody: { stopnie: { nr: number; wierzcholki: Punkt[] }[]; poleOtworuMm2: number; hMm: number };
  };

type V = [number, number, number];
const SRODEK: Punkt = [0, 0];
const wMm = (v: V): V => [v[0] * 1000, -v[2] * 1000, v[1] * 1000];

describe.each(['schody-proste-16', 'schody-l-8-plus-8', 'schody-zabiegowe'])(
  'wzorzec %s',
  (nazwa) => {
    const projekt = wczytaj(nazwa);
    const dom = projekt.objects.find((o) => o.type === 'house') as ObiektTypu<'house'>;
    const { schody } = oczekiwane(nazwa);
    const s = siatkaObiektu(dom, SRODEK);
    const stopnie = trojkaty(s, 'schody').flat().map(wMm);

    it('obwiednia schodów ±1 mm: rzut = suma stopni, pion = posadzka … wierzch ostatniego stopnia', () => {
      const wsp = schody.stopnie.flatMap((x) => x.wierzcholki);
      const f = dom.floors[0];
      const n = dom.floors[0]?.stairs[0]?.risers ?? 0;
      const H = (f?.height ?? 0) + (f?.slab ?? 0);
      const wierzch = Math.round((H * (n - 1)) / n);
      const oczek = {
        min: [
          Math.min(...wsp.map((p) => p[0])) + dom.pos[0],
          Math.min(...wsp.map((p) => p[1])) + dom.pos[1],
          0,
        ],
        max: [
          Math.max(...wsp.map((p) => p[0])) + dom.pos[0],
          Math.max(...wsp.map((p) => p[1])) + dom.pos[1],
          wierzch,
        ],
      };
      for (const i of [0, 1, 2] as const) {
        expect(
          Math.abs(Math.min(...stopnie.map((p) => p[i])) - (oczek.min[i] as number)),
          `min${i}`,
        ).toBeLessThan(1);
        expect(
          Math.abs(Math.max(...stopnie.map((p) => p[i])) - (oczek.max[i] as number)),
          `max${i}`,
        ).toBeLessThan(
          // Podniesienia różnią się najwyżej o 1 mm (suma zaokrągleń).
          i === 2 ? 1.001 : 1,
        );
      }
    });

    it('otwór stropu = rzut schodów: pole wierzchu stropu = pole obrysu wewnętrznego − pole otworu', () => {
      const f = dom.floors[0];
      const wierzchStropu = (f?.height ?? 0) + (f?.slab ?? 0);
      const g = geometriaSchodow(f?.stairs[0] as never, wierzchStropu);
      expect(Math.abs(pole(g.otwor) - schody.poleOtworuMm2)).toBeLessThan(1);
      // Jedyne trójkąty stropu o wszystkich wierzchołkach na tej wysokości to wierzch stropu nad parterem.
      const gora = trojkaty(s, 'stropy').filter((t) =>
        t.every((v) => Math.abs(v[1] * 1000 - wierzchStropu) < 1e-3),
      );
      expect(gora.length).toBeGreaterThan(0);
      const wewn = (dom.size[0] - 2 * dom.wallThickness) * (dom.size[1] - 2 * dom.wallThickness);
      expect(Math.abs(poleTrojkatow(gora) * 1e6 - (wewn - schody.poleOtworuMm2))).toBeLessThan(
        wewn * 1e-6 + 2,
      );
    });

    it('bryły zamknięte: stopnie, strop z otworem i ściany', () => {
      expect(krawedzieOtwarte(trojkaty(s, 'schody'))).toEqual([]);
      expect(krawedzieOtwarte(trojkaty(s, 'stropy'))).toEqual([]);
      expect(krawedzieOtwarte(trojkaty(s, 'sciany'))).toEqual([]);
    });

    it('schody blokują pieszego na kondygnacji parteru i na piętrze (wylot), przeszkody = rzut schodów', () => {
      const f = dom.floors[0];
      const g = geometriaSchodow(f?.stairs[0] as never, (f?.height ?? 0) + (f?.slab ?? 0));
      const pole0 = (p: ReturnType<typeof przeszkodySpaceru>) =>
        p.filter((x) => x.rodzaj === 'wielokat' && Math.abs(pole(x.punkty) - pole(g.otwor)) < 1)
          .length;
      expect(pole0(przeszkodySpaceru(projekt, null))).toBe(1);
      expect(pole0(przeszkodySpaceru(projekt, dom.floors[1]?.id ?? null))).toBe(1);
    });
  },
);

describe('stopnie: wysokości', () => {
  it('wierzch stopnia k = posadzka + suma podniesień (L: spocznik na 8 · 175 = 1400 mm)', () => {
    const projekt = wczytaj('schody-l-8-plus-8');
    const dom = projekt.objects.find((o) => o.type === 'house') as ObiektTypu<'house'>;
    const s = siatkaObiektu(dom, SRODEK);
    const wysokosci = new Set(
      trojkaty(s, 'schody')
        .flat()
        .map((v) => Math.round(v[1] * 1000)),
    );
    expect(wysokosci.has(1400)).toBe(true);
    expect(wysokosci.has(175)).toBe(true);
    expect(Math.max(...wysokosci)).toBe(2625);
  });
});

describe('skrzydła drzwi', () => {
  const dom = (hinge?: 'start' | 'end', swing?: 'in' | 'out') =>
    obiekt({
      id: 'dom-1',
      type: 'house',
      pos: [0, 0],
      rot: 0,
      size: [8000, 8000],
      height: 2700,
      roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
      walls: [
        {
          side: 0,
          openings: [
            {
              id: 'd1',
              kind: 'door',
              at: 3000,
              width: 1000,
              height: 2100,
              sill: 0,
              ...(hinge ? { hinge, swing } : {}),
            },
          ],
        },
      ],
    });
  const skrzydlo = (hinge?: 'start' | 'end', swing?: 'in' | 'out') =>
    trojkaty(siatkaObiektu(dom(hinge, swing), SRODEK), 'skrzydla')
      .flat()
      .map(wMm);

  it('drzwi bez hinge/swing nie mają skrzydła (jak dotąd)', () => {
    expect(skrzydlo()).toEqual([]);
  });

  it('do wnętrza, zawiasy na początku: płyta 40 mm przy x = 3000 (odsunięta o 1 mm), długość 1 m w głąb ściany (+y)', () => {
    const p = skrzydlo('start', 'in');
    const x = p.map((v) => v[0]);
    const y = p.map((v) => v[1]);
    expect(Math.min(...x)).toBeCloseTo(3001, 2); // 1 mm od zawiasu
    expect(Math.max(...x)).toBeCloseTo(3040, 2);
    // Zawias w połowie grubości ściany (200 mm), skrzydło idzie do wnętrza (+y działki).
    expect(Math.min(...y)).toBeCloseTo(200, 2);
    expect(Math.max(...y)).toBeCloseTo(1200, 2);
    expect(Math.max(...p.map((v) => v[2]))).toBeCloseTo(2100, 2);
  });

  it('na zewnątrz, zawiasy na końcu: płyta przy x = 4000 idąca w −y', () => {
    const p = skrzydlo('end', 'out');
    const x = p.map((v) => v[0]);
    const y = p.map((v) => v[1]);
    expect(Math.min(...x)).toBeCloseTo(3960, 2);
    expect(Math.max(...x)).toBeCloseTo(3999, 2);
    expect(Math.min(...y)).toBeCloseTo(-800, 2);
    expect(Math.max(...y)).toBeCloseTo(200, 2);
  });

  it('skrzydło otwarte na zewnątrz nie zmienia przejścia: nie jest przeszkodą w spacerze', () => {
    const projekt = { ...wczytaj('dom-3-kondygnacje'), objects: [dom('start', 'out')] };
    const liczba = przeszkodySpaceru(projekt).filter((x) => x.rodzaj === 'wielokat').length;
    const bez = przeszkodySpaceru({ ...projekt, objects: [dom()] }).filter(
      (x) => x.rodzaj === 'wielokat',
    ).length;
    expect(liczba).toBe(bez);
  });

  it('drzwi ściany działowej: skrzydło 800 mm na kondygnacji, left/right względem kierunku', () => {
    const p = wczytaj('dom-3-kondygnacje');
    const d = p.objects.find((o) => o.type === 'partition') as ObiektTypu<'partition'>;
    const sciana = (swing: 'left' | 'right') =>
      obiekt({ ...d, doors: [{ id: 'dw', at: 3000, width: 800, hinge: 'end', swing }] });
    const x = (swing: 'left' | 'right') =>
      trojkaty(
        siatkaObiektu(sciana(swing), SRODEK, ARCHITEKTURA_BRAK, { poziom: 3000 }),
        'skrzydla',
      )
        .flat()
        .map(wMm);
    const lewo = x('left');
    const prawo = x('right');
    // Łamana biegnie +y (x = 10000): lewo = −x, prawo = +x; zawias na końcu (y = 10400 + 3800).
    expect(Math.max(...lewo.map((v) => v[0]))).toBeCloseTo(10000, 2);
    expect(Math.min(...lewo.map((v) => v[0]))).toBeCloseTo(9200, 2);
    expect(Math.min(...prawo.map((v) => v[0]))).toBeCloseTo(10000, 2);
    expect(Math.max(...prawo.map((v) => v[0]))).toBeCloseTo(10800, 2);
    expect(Math.min(...lewo.map((v) => v[2]))).toBeCloseTo(3000, 2);
    expect(Math.max(...lewo.map((v) => v[2]))).toBeCloseTo(5100, 2);
    expect(Math.abs(Math.max(...lewo.map((v) => v[1])) - 14200)).toBeLessThan(1.001);
  });
});

describe('regresja: rzut schodów stykający się z obrysem wewnętrznym (ziarno -1131699482)', () => {
  it('strop 1 mm z otworem schodów obróconych o 296,51° przy ścianie: bryła zamknięta', () => {
    const d = obiekt({
      id: 'dom-1',
      type: 'house',
      pos: [0, 0],
      rot: 0,
      size: [4000, 4000],
      height: 3801,
      roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
      walls: [],
      pietra: [
        { wysokosc: 2000, strop: 1 },
        { wysokosc: 1800, strop: 0 },
      ],
      schody: [
        {
          kind: 'straight',
          width: 600,
          risers: 3,
          going: 200,
          turn: 'left',
          podzial: 0,
          pos: [400, 401],
          rot: 29651,
        },
      ],
    });
    const s = siatkaObiektu(d, [20000, 25000]);
    for (const c of ['sciany', 'stropy', 'schody'] as const) {
      expect(krawedzieOtwarte(trojkaty(s, c)), c).toEqual([]);
    }
  });
});
