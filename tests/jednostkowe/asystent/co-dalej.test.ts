import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { coDalej, odczytajWskazowki, WskazowkaSchemat } from '@/asystent/coDalej';
import { ProjektSchemat, type Projekt } from '@/projekt/schemat';
import { bledyTresci, PROJEKTY, projekt } from './wspolne';

const KAT = 'tests/wzorcowe/pomoc-fikcyjna/';
const surowe: unknown = JSON.parse(readFileSync(`${KAT}co-dalej.json`, 'utf8'));
const wynik = odczytajWskazowki(surowe);
if (!wynik.ok) throw new Error(wynik.blad.join());
const wskazowki = wynik.wartosc.wskazowki;
const wzorzec = JSON.parse(readFileSync('tests/wzorcowe/asystent.co-dalej.json', 'utf8')) as Record<
  string,
  string[]
>;
const ids = (l: { id: string }[]) => l.map((x) => x.id);

describe('coDalej — 8 projektów × ostrzeżenia 0 i 3 = wzorzec Python', () => {
  it.each(Object.keys(PROJEKTY))('%s', (nazwa) => {
    const p = projekt(nazwa);
    for (const o of [0, 3]) {
      const oczekiwane = wzorzec[`${nazwa}|ostrzezenia-${String(o)}`];
      if (oczekiwane === undefined) throw new Error('brak wzorca');
      expect(ids(coDalej(p, wskazowki, { ostrzezeniaRegul: o }, 100))).toEqual(oczekiwane);
      const trzy = ids(coDalej(p, wskazowki, { ostrzezeniaRegul: o }));
      expect(trzy).toEqual(oczekiwane.slice(0, 3));
      expect(new Set(trzy).size).toBe(trzy.length);
    }
  });
  it('limit: 0, ujemny i domyślny; deterministycznie', () => {
    const p = projekt('pusty');
    const k = { ostrzezeniaRegul: 0 };
    expect(coDalej(p, wskazowki, k, 0)).toEqual([]);
    expect(coDalej(p, wskazowki, k, -2)).toEqual([]);
    expect(coDalej(p, wskazowki, k)).toHaveLength(3);
    expect(coDalej(p, [...wskazowki].reverse(), k)).toEqual(coDalej(p, wskazowki, k));
  });
  it('powtórzone id w danych liczy się raz', () => {
    const w = wskazowki.find((x) => x.id === 'remis-a');
    if (w === undefined) throw new Error('brak');
    const wynikPowt = coDalej(projekt('pusty'), [w, w, w], { ostrzezeniaRegul: 0 }, 10);
    expect(ids(wynikPowt)).toEqual(['remis-a']);
  });
});

describe('format wskazówek', () => {
  it('dane fikcyjne przechodzą, treść bez cyfr i z krótkimi zdaniami', () => {
    for (const w of wskazowki) expect(bledyTresci(w.id, w.tekst), w.id).toEqual([]);
  });
  const baza = wskazowki[0];
  if (baza === undefined) throw new Error('brak');
  it.each([
    ['panel spoza listy', { ...baza, cel: { rodzaj: 'panel', panel: 'nie-ma' } }],
    ['panel constructor', { ...baza, cel: { rodzaj: 'panel', panel: 'constructor' } }],
    ['panel __proto__', { ...baza, cel: { rodzaj: 'panel', panel: '__proto__' } }],
    ['panel toString', { ...baza, cel: { rodzaj: 'panel', panel: 'toString' } }],
    ['nieznany rodzaj celu', { ...baza, cel: { rodzaj: 'strona' } }],
    ['nieznany warunek', { ...baza, gdy: ['ma-jacht'] }],
    ['nieznany warunek w niegdy', { ...baza, niegdy: ['ma-jacht'] }],
    ['tekst 161 znaków', { ...baza, tekst: 'x'.repeat(161) }],
    ['priorytet niecałkowity', { ...baza, priorytet: 1.5 }],
    ['priorytet ujemny', { ...baza, priorytet: -1 }],
    ['id z wielką literą', { ...baza, id: 'Duze' }],
    ['dodatkowe pole', { ...baza, operacja: {} }],
  ])('%s → odrzucone', (_n, w) => {
    expect(WskazowkaSchemat.safeParse(w).success).toBe(false);
  });
  it('tekst 160 znaków przechodzi', () => {
    expect(WskazowkaSchemat.safeParse({ ...baza, tekst: 'x'.repeat(160) }).success).toBe(true);
  });
  it('plik: duplikat id i błąd schematu → lista komunikatów', () => {
    const dup = { ...(surowe as object), wskazowki: [baza, baza] };
    const a = odczytajWskazowki(dup);
    expect(!a.ok && a.blad.join()).toContain('duplikat id wskazówki');
    const b = odczytajWskazowki(null);
    expect(!b.ok && b.blad.join()).toContain('wskazówki');
    expect(odczytajWskazowki({ ...(surowe as object), zweryfikowane: true }).ok).toBe(false);
  });
});

describe('wydajność coDalej na projekcie z 1000 obiektami', () => {
  function duzy(): Projekt {
    const p = projekt('pusty');
    const drzewa = Array.from({ length: 1000 }, (_, i) => ({
      id: `drzewo-${String(i)}`,
      type: 'tree' as const,
      pos: [1000 + i, 1000] as [number, number],
      rot: 0,
      size: [1000, 1000] as [number, number],
      kind: 'deciduous' as const,
      height: 5000,
    }));
    return ProjektSchemat.parse({ ...p, objects: drzewa });
  }
  it('najlepszy z 15 pomiarów mieści się w progu', () => {
    const p = duzy();
    const k = { ostrzezeniaRegul: 3 };
    for (let i = 0; i < 3; i++) coDalej(p, wskazowki, k);
    let najlepszy = Infinity;
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now();
      coDalej(p, wskazowki, k);
      najlepszy = Math.min(najlepszy, performance.now() - t0);
    }
    console.warn(`coDalej, 1000 obiektów, najlepszy z 15: ${najlepszy.toFixed(3)} ms`);
    expect(najlepszy).toBeLessThan(PROG_MS);
  });
});
const PROG_MS = 10;
