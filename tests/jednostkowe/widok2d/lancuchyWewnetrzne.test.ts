import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { polozeniePunktu } from '@/geometria/wielokat';
import { ukladDomu } from '@/projekt/sciany';
import type { Dom, Projekt } from '@/projekt/schemat';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { lancuchyWewnetrzne, otworyKondygnacji } from '@/widok2d/lancuchyWewnetrzne';
import { wczytajTekst } from '@/zapis/plik';

// E22-10a: łańcuchy wymiarów wewnętrznych = ręcznie (niezależny skrypt) wyliczone oczekiwania.

const WZORCE = new URL('../../wzorcowe/', import.meta.url);
const OCZEKIWANE = new URL('./wymiary-wewnetrzne/', import.meta.url);

function wzorzec(nazwa: string): Projekt {
  const w = wczytajTekst(readFileSync(new URL(`${nazwa}.planer.json`, WZORCE), 'utf8'));
  if (!w.ok) throw new Error(nazwa);
  return w.wartosc.projekt;
}

interface Oczekiwane {
  kondygnacje: Record<
    string,
    {
      pokoj: string;
      punktWewnatrz: Punkt;
      boki: { od: Punkt; do: Punkt; dlugosc: number; odcinki: number[] }[];
    }[]
  >;
}

const NAZWY = [
  'pomieszczenia-L-z-korytarzem',
  'pomieszczenia-prostokat-3-pokoje',
  'dom-pietrowy-pokoje-schody',
];

describe.each(NAZWY)('łańcuchy wewnętrzne: %s', (nazwa) => {
  const projekt = wzorzec(nazwa);
  const dom = projekt.objects.find((o) => o.type === 'house') as Dom;
  const oczek = JSON.parse(
    readFileSync(new URL(`${nazwa}.oczekiwane.json`, OCZEKIWANE), 'utf8'),
  ) as Oczekiwane;

  it.each(Object.keys(oczek.kondygnacje))('kondygnacja %s', (floorId) => {
    const { naDzialke } = ukladDomu(dom);
    const pom = pomieszczeniaKondygnacji(projekt, dom.id, floorId).pomieszczenia;
    const lancuchy = lancuchyWewnetrzne(
      pom.map((p) => ({ klucz: p.klucz, wielokat: p.wielokat.map(naDzialke) })),
      otworyKondygnacji(projekt, dom, floorId),
    );
    const lista = oczek.kondygnacje[floorId] ?? [];
    expect(pom).toHaveLength(lista.length);
    for (const o of lista) {
      // Pokój z oczekiwań = pomieszczenie zawierające jego punkt (lokalny → działki).
      const p = pom.find((x) => polozeniePunktu(o.punktWewnatrz, x.wielokat) === 'wewnatrz');
      expect(p, `pokój ${o.pokoj}`).toBeDefined();
      const mam = lancuchy
        .filter((l) => l.pomieszczenie === p?.klucz)
        .map((l) => JSON.stringify([l.dlugosc, l.odcinki]))
        .sort();
      const chce = o.boki.map((b) => JSON.stringify([b.dlugosc, b.odcinki])).sort();
      expect(mam, `pokój ${o.pokoj}`).toEqual(chce);
    }
    for (const l of lancuchy) {
      expect(l.odcinki.reduce((s, x) => s + x, 0)).toBe(l.dlugosc);
      expect(Number.isInteger(l.dlugosc)).toBe(true);
      expect(l.odcinki.every((x) => Number.isInteger(x) && x > 0)).toBe(true);
    }
  });
});

describe('lancuchyWewnetrzne: własności', () => {
  const kwadrat: Punkt[] = [
    [0, 0],
    [4000, 0],
    [4000, 3000],
    [0, 3000],
  ];
  it('niezależny od kierunku obiegu wejścia; wnętrze po lewej', () => {
    const a = lancuchyWewnetrzne([{ klucz: 'a', wielokat: kwadrat }], []);
    const b = lancuchyWewnetrzne([{ klucz: 'a', wielokat: [...kwadrat].reverse() }], []);
    expect(a.map((l) => l.dlugosc).sort()).toEqual([3000, 3000, 4000, 4000]);
    expect(b.map((l) => [l.od, l.do])).toEqual(a.map((l) => [l.od, l.do]).sort(() => 0));
    expect(a[0]?.normalna).toEqual([0, 1]);
  });
  it('otwór poza licem lub nierównoległy jest pomijany; otwór na licu dzieli bok', () => {
    const l = lancuchyWewnetrzne(
      [{ klucz: 'a', wielokat: kwadrat }],
      [
        { od: [1000, -100], do: [2000, -100], odsuniecie: 100 },
        { od: [1000, -300], do: [2000, -300], odsuniecie: 100 },
        { od: [1000, -100], do: [2000, 0], odsuniecie: 100 },
      ],
    );
    expect(l[0]?.odcinki).toEqual([1000, 1000, 2000]);
    expect(l.slice(1).every((x) => x.odcinki.length === 1)).toBe(true);
  });
});
