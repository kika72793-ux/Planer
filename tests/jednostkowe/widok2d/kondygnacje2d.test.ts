import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import {
  danePrzelacznika,
  naAktywnejKondygnacji,
  obiektyKondygnacji,
  podkladKondygnacji,
} from '@/widok2d/kondygnacje2d';
import { rysunekObiektu } from '@/widok2d/obiekty2d';
import { wczytajTekst } from '@/zapis/plik';

// E13-01c: filtr kondygnacji w rzucie 2D (wzorzec dom-3-kondygnacje: piwnica, parter, piętro).

function wzorzec(): Projekt {
  const w = wczytajTekst(
    readFileSync(new URL('../../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url), 'utf8'),
  );
  if (!w.ok) throw new Error('wzorzec');
  return w.wartosc.projekt;
}
const obiekty = wzorzec().objects;
const scianaParteru: Obiekt = {
  ...obiektDomyslny('partition', 'sciana-p', [8000, 15_000]),
  floor: 'dom-1-parter',
};
const bezFloor: Obiekt = obiektDomyslny('partition', 'sciana-b', [8000, 16_000]);
const luzna: Obiekt = obiektDomyslny('partition', 'sciana-l', [100, 100]);
const wszystko = [...obiekty, scianaParteru, bezFloor, luzna];
const ids = (l: readonly Obiekt[]) => l.map((o) => o.id);

describe('przełącznik kondygnacji', () => {
  it('dom z trzema kondygnacjami: lista od dołu, aktywna wskazana, brak id → parter', () => {
    const d = danePrzelacznika(obiekty, null, 'dom-1-pietro');
    expect(d?.kondygnacje.map((k) => k.nazwa)).toEqual(['Piwnica', 'Parter', 'Piętro']);
    expect(d?.aktywna).toBe('dom-1-pietro');
    expect(danePrzelacznika(obiekty, 'dom-1', null)?.aktywna).toBe('dom-1-parter');
    expect(danePrzelacznika(obiekty, null, 'nie-ma')?.aktywna).toBe('dom-1-parter');
  });
  it('dom z jedną kondygnacją: brak przełącznika', () => {
    expect(danePrzelacznika([obiektDomyslny('house', 'dom-2', [0, 0])], null, null)).toBeNull();
  });
});

describe('obiektyKondygnacji', () => {
  it('ściana piętra znika na parterze, a ściany parteru (jawne i domyślne) znikają na piętrze', () => {
    expect(ids(obiektyKondygnacji(wszystko, 'dom-1-parter'))).not.toContain('sciana-1');
    expect(ids(obiektyKondygnacji(wszystko, 'dom-1-pietro'))).toContain('sciana-1');
    const pietro = ids(obiektyKondygnacji(wszystko, 'dom-1-pietro'));
    expect(pietro).not.toContain('sciana-p');
    expect(pietro).not.toContain('sciana-b');
  });
  it('ściana luźna poza domem jest zawsze; bez aktywnej kondygnacji nic nie jest ukryte', () => {
    expect(ids(obiektyKondygnacji(wszystko, 'dom-1-pietro'))).toContain('sciana-l');
    expect(obiektyKondygnacji(wszystko, null)).toBe(wszystko);
  });
});

describe('podkładKondygnacji', () => {
  it('na piętrze podkładem są ściany parteru; na piwnicy brak podkładu', () => {
    expect(ids(podkladKondygnacji(wszystko, 'dom-1-pietro'))).toEqual(['sciana-p', 'sciana-b']);
    expect(podkladKondygnacji(wszystko, 'dom-1-piwnica')).toEqual([]);
    expect(podkladKondygnacji(wszystko, null)).toEqual([]);
  });
});

describe('otwory na rzucie', () => {
  const dom = obiekty.find((o) => o.id === 'dom-1') as Obiekt;
  it('rysuje otwory tylko aktywnej kondygnacji', () => {
    expect(rysunekObiektu(dom, 'dom-1-parter').drzwi).toHaveLength(1);
    expect(rysunekObiektu(dom, 'dom-1-parter').okna).toHaveLength(0);
    expect(rysunekObiektu(dom, 'dom-1-pietro').okna).toHaveLength(1);
    expect(rysunekObiektu(dom, 'dom-1-pietro').drzwi).toHaveLength(0);
    expect(rysunekObiektu(dom, 'dom-1-piwnica').okna).toHaveLength(1);
    expect(rysunekObiektu(dom).okna).toHaveLength(2);
  });
});

describe('naAktywnejKondygnacji', () => {
  const dodaj = (o: Obiekt) => ({ type: 'addObject' as const, object: o });
  it('ściana w domu na piętrze dostaje floor piętra; na parterze zostaje bez pola', () => {
    const wDomu = obiektDomyslny('partition', 'sciana-9', [8000, 15_000]);
    const op = naAktywnejKondygnacji(dodaj(wDomu), obiekty, 'dom-1-pietro');
    expect(op.type === 'addObject' && 'floor' in op.object && op.object.floor).toBe('dom-1-pietro');
    expect(naAktywnejKondygnacji(dodaj(wDomu), obiekty, 'dom-1-parter')).toEqual(dodaj(wDomu));
  });
  it('ściana poza domem i inne operacje bez zmian', () => {
    const poza = dodaj(luzna);
    expect(naAktywnejKondygnacji(poza, obiekty, 'dom-1-pietro')).toBe(poza);
    const inna = dodaj(obiektDomyslny('well', 'studnia-1', [0, 0]));
    expect(naAktywnejKondygnacji(inna, obiekty, 'dom-1-pietro')).toBe(inna);
  });
});

describe('łuki drzwi zewnętrznych (E13-03a)', () => {
  const dom = obiekty.find((o) => o.id === 'dom-1') as Obiekt;
  it('drzwi parteru ze skrzydłem do środka i zawiasami na początku mają łuk, okno — nie', () => {
    const l = rysunekObiektu(dom, 'dom-1-parter').luki;
    expect(l).toHaveLength(1);
    // Ściana 0 leży wzdłuż osi x (drzwi at 4000, szer. 1000), normalna zewnętrzna ku −y.
    expect(l[0]?.promien).toBe(1000);
    expect(l[0]?.srodek).toEqual([9000, 10_000]);
    expect(l[0]?.do[1]).toBe(11_000);
    expect(rysunekObiektu(dom, 'dom-1-pietro').luki).toEqual([]);
  });
  it('na zewnątrz odwraca stronę skrzydła', () => {
    const kopia = structuredClone(dom) as typeof dom & {
      walls: { openings: { swing?: string }[] }[];
    };
    const d = kopia.walls[0]?.openings[0];
    if (d) d.swing = 'out';
    expect(rysunekObiektu(kopia, 'dom-1-parter').luki[0]?.do[1]).toBe(9000);
  });
});
