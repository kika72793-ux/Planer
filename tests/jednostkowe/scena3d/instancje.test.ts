import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wczytajTekst } from '@/zapis/plik';
import {
  czyInstancjonowany,
  instancjeZieleni,
  pojemnoscInstancji,
  RODZAJE_INSTANCJI,
  siatkaJednostkowa,
} from '@/scena3d/instancje';
import { siatkaObiektu } from '@/scena3d/modele';
import { obiekt } from './pomocnicze-modele';

const drzewo = (nad: Record<string, unknown> = {}) =>
  obiekt({
    id: 'd',
    type: 'tree',
    pos: [5000, 7000],
    rot: 0,
    size: [4000, 4000],
    height: 8000,
    kind: 'deciduous',
    ...nad,
  });

type V = [number, number, number];
function wierzcholki(poz: Float32Array, od: number, liczba: number): V[] {
  const w: V[] = [];
  for (let i = od * 3; i < (od + liczba) * 3; i++) {
    w.push([poz[i * 3] as number, poz[i * 3 + 1] as number, poz[i * 3 + 2] as number]);
  }
  return w;
}

describe('czyInstancjonowany', () => {
  it('drzewo i krzew; iglaste o height < 3 mm zostaje zwykłym modelem', () => {
    expect(czyInstancjonowany(drzewo())).toBe(true);
    expect(czyInstancjonowany(drzewo({ kind: 'conifer', height: 3 }))).toBe(true);
    expect(czyInstancjonowany(drzewo({ kind: 'conifer', height: 2 }))).toBe(false);
    expect(czyInstancjonowany(drzewo({ kind: 'conifer', height: 1 }))).toBe(false);
    expect(czyInstancjonowany(drzewo({ kind: 'deciduous', height: 1 }))).toBe(true);
  });
});

describe('instancjeZieleni', () => {
  it('cztery grupy w stałej kolejności; puste dla pustej listy', () => {
    const g = instancjeZieleni([], [0, 0]);
    expect(g.map((x) => x.rodzaj)).toEqual([...RODZAJE_INSTANCJI]);
    expect(g.every((x) => x.instancje.length === 0)).toBe(true);
  });
  it('wzorzec: wierzchołki instancji = części siatkaObiektu (multizbiór, 0,005 mm)', () => {
    const w = wczytajTekst(readFileSync('tests/wzorcowe/zielen-i-samochody.planer.json', 'utf8'));
    if (!w.ok) throw new Error(w.blad.komunikat);
    const obiekty = w.wartosc.projekt.objects;
    const srodek: [number, number] = [1000, 2000];
    const grupy = instancjeZieleni(obiekty, srodek);
    let sprawdzone = 0;
    for (const o of obiekty) {
      if (!czyInstancjonowany(o)) continue;
      const siatka = siatkaObiektu(o, srodek);
      const wzor = (nazwa: string) => {
        const c = siatka.czesci.find((x) => x.nazwa === nazwa);
        return c ? wierzcholki(siatka.pozycje, c.od, c.liczba) : [];
      };
      // Pień (drzewo) i korona (drzewo, krzew) osobno.
      const wynik = (nazwy: string[]) =>
        grupy
          .filter((g) => nazwy.includes(g.rodzaj))
          .flatMap((g) =>
            g.instancje
              .filter((i) => i.id === o.id)
              .flatMap((i) =>
                wierzcholki(g.siatka.pozycje, 0, g.siatka.pozycje.length / 9).map((v): V => [
                  v[0] * i.skala[0] + i.przesuniecie[0],
                  v[1] * i.skala[1] + i.przesuniecie[1],
                  v[2] * i.skala[2] + i.przesuniecie[2],
                ]),
              ),
          );
      const pary: [string, string[]][] = [
        ['korona', ['korona-lisciasta', 'korona-iglasta', 'krzew']],
      ];
      if (o.type === 'tree') pary.push(['pien', ['pien']]);
      for (const [czesc, rodzaje] of pary) {
        const oczekiwane = wzor(czesc);
        const dostane = wynik(rodzaje);
        expect(dostane, `${o.id} ${czesc}`).toHaveLength(oczekiwane.length);
        for (const u of oczekiwane) {
          const k = dostane.findIndex((v) =>
            v.every((x, i) => Math.abs(x - (u[i] as number)) < 5e-6),
          );
          expect(k, `${o.id} ${czesc}: brak wierzchołka ${u.join(', ')}`).toBeGreaterThanOrEqual(0);
          dostane.splice(k, 1);
        }
        sprawdzone++;
      }
    }
    expect(sprawdzone).toBeGreaterThan(0);
  });
  it('rot nie zmienia instancji; drzewo = pień + korona, krzew = jedna instancja', () => {
    const a = instancjeZieleni([drzewo()], [0, 0]);
    const b = instancjeZieleni([drzewo({ rot: 3000 })], [0, 0]);
    expect(b.map((g) => g.instancje.map((i) => i.skala))).toEqual(
      a.map((g) => g.instancje.map((i) => i.skala)),
    );
    expect(a.map((g) => g.instancje.length)).toEqual([1, 1, 0, 0]);
    const k = instancjeZieleni(
      [obiekt({ id: 'k', type: 'shrub', pos: [0, 0], rot: 0, size: [1000, 1000], height: 800 })],
      [0, 0],
    );
    expect(k.map((g) => g.instancje.length)).toEqual([0, 0, 0, 1]);
  });
  it('siatki jednostkowe są w cache i niepuste', () => {
    for (const r of RODZAJE_INSTANCJI) {
      expect(siatkaJednostkowa(r)).toBe(siatkaJednostkowa(r));
      expect(siatkaJednostkowa(r).pozycje.length).toBeGreaterThan(0);
    }
  });
  it('pojemność to potęga 2', () => {
    expect([0, 1, 2, 3, 5, 8, 9].map(pojemnoscInstancji)).toEqual([1, 1, 2, 4, 8, 8, 16]);
  });
});
