import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  kierunkiUstawienia,
  miesciSieGdziekolwiek,
  ocenUstawienie,
  propozycjeUstawienia,
} from '@/gotowce/dopasowanie';
import { obiektyUkladu } from '@/gotowce/katalog';
import { operacjaWstawUklad, type Przeksztalcenie } from '@/projekt/przeksztalcenia';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';

/* E14-02b — przypadki brzegowe oceny i propozycji (ogrodzenie, dom „L”, kierunki, ostrzeżenia). */

const plik = (s: string) => fileURLToPath(new URL(s, import.meta.url));
const wczytaj = (sciezka: string): Projekt => {
  const w = wczytajTekst(readFileSync(plik(sciezka), 'utf8'));
  if (!w.ok) throw new Error(sciezka);
  return w.wartosc.projekt;
};
const wzorzec = (n: string) => wczytaj(`../../wzorcowe/${n}.planer.json`);
const uklad = (n: string) => wczytaj(`../../../dane/gotowce/uklady/${n}.planer.json`);
const DZIEN = '2026-06-01';
const PARTEROWY = 'parterowy-3-sypialnie-dwuspadowy';
const PIETROWY = 'pietrowy-4-sypialnie-garaz';
const przesuniecie = (dx: number, dy: number): Przeksztalcenie => ({
  odbicie: false,
  obrot: 0,
  przesuniecie: [dx, dy],
});
const ocena = (p: Projekt, u: Projekt, przeks: Przeksztalcenie, zastap?: string) => {
  const w = operacjaWstawUklad(obiektyUkladu(u), p.objects, przeks, zastap);
  if (!w) throw new Error('wstawienie');
  const o = ocenUstawienie(p, w.op, null, DZIEN);
  if (!o.ok) throw new Error(o.blad);
  return o.wartosc;
};

describe('kolizje z ogrodzeniem i domem „L”', () => {
  const demo = wzorzec('demo-20x48');
  const ogrodzenie = (y: number) =>
    ({
      id: 'ogrodzenie-1',
      type: 'fence',
      points: [
        [0, y],
        [20800, y],
      ],
      height: 1500,
      gates: [],
    }) as Obiekt;

  it('ogrodzenie przez dom koliduje, wzdłuż krawędzi domu — nie', () => {
    // dom układu (5000, 8000) 13000 × 10000 przesunięty o (−4000, 22000): y 30000…40000
    const u = uklad(PARTEROWY);
    const przez = { ...demo, objects: [...demo.objects, ogrodzenie(35000)] };
    expect(
      ocena(przez, u, przesuniecie(-4000, 22000)).kolizje.map((k) => k.idIstniejacego),
    ).toEqual(['ogrodzenie-1']);
    const wzdluz = { ...demo, objects: [...demo.objects, ogrodzenie(30000)] };
    expect(ocena(wzdluz, u, przesuniecie(-4000, 22000)).kolizje).toEqual([]);
  });

  it('dom „L” (obrys niewypukły): wnęka to styk, nachodzenie to kolizja', () => {
    const p = wzorzec('dom-L-szesc-scian'); // L: x 5000…17000, y 10000…16000 i x 5000…12000, y 16000…20000
    const u = uklad(PARTEROWY);
    // dom układu (5000, 8000) → (12000, 16000): styk z ramieniem L (x = 12000) i podstawą (y = 16000)
    expect(ocena(p, u, przesuniecie(7000, 8000)).kolizje).toEqual([]);
    const nach = ocena(p, u, przesuniecie(7000, 7000));
    expect(nach.kolizje.map((k) => k.idIstniejacego)).toEqual(['dom-1']);
  });
});

describe('kierunki ustawienia', () => {
  it('bok przy drodze wyznacza kąt bazowy: CCW → 0, CW (bok 3) → 0 po odwróceniu', () => {
    const demo = wzorzec('demo-20x48');
    expect(kierunkiUstawienia(demo.site)).toEqual([0, 9000, 18000, 27000]);
    const cw = {
      boundary: [
        [0, 0],
        [0, 40000],
        [20000, 40000],
        [20000, 0],
      ] as [number, number][],
      road: { edge: 3 },
    };
    expect(kierunkiUstawienia(cw)).toEqual([0, 9000, 18000, 27000]);
  });

  it('bez drogi — najdłuższy bok', () => {
    const { road: _r, ...bezDrogi } = wzorzec('demo-20x48').site;
    expect(kierunkiUstawienia(bezDrogi)[0]).toBe(9000);
  });

  it('działka CW z linią zabudowy: propozycje szanują linię (bok 0 = x = 0)', () => {
    const p = structuredClone(wzorzec('plan-miejscowy-wskazniki'));
    p.site.boundary = [
      [0, 0],
      [0, 40000],
      [20000, 40000],
      [20000, 0],
    ];
    p.site.road = { edge: 3 };
    if (p.site.rules.local) p.site.rules.local.buildingLines = [{ edge: 0, distance: 6000 }];
    p.objects = [];
    const wynik = propozycjeUstawienia(p, uklad(PARTEROWY), null, DZIEN);
    expect(wynik.propozycje.length).toBeGreaterThan(0);
    for (const x of wynik.propozycje) {
      const linia = x.ocena.linieZabudowy.find((w) => w.bok === 0);
      expect(linia?.status).toBe('spelnia');
      expect(linia?.wartosc).toBeGreaterThanOrEqual(6000);
    }
  });

  it('wierzchołek współliniowy w granicy nie przeszkadza', () => {
    const p = structuredClone(wzorzec('demo-20x48'));
    p.site.boundary = [
      [0, 0],
      [10000, 0],
      [20800, 0],
      [20800, 48100],
      [0, 48100],
    ];
    p.site.road = { edge: 0 };
    p.objects = [];
    expect(
      propozycjeUstawienia(p, uklad(PARTEROWY), null, DZIEN).propozycje.length,
    ).toBeGreaterThan(0);
  });
});

describe('miesciSieGdziekolwiek — pole działki', () => {
  it('układ większy polem niż działka odpada od razu', () => {
    const t = wzorzec('dzialka-trapez-dom-i-wiata-przy-skosie'); // 650 m²
    expect(miesciSieGdziekolwiek(t.site, [30000, 30000])).toBe(false);
  });
});

describe('powody i ostrzeżenia', () => {
  it('układ bez obiektów — powód', () => {
    const u = { ...uklad(PARTEROWY), objects: [] };
    const w = propozycjeUstawienia(wzorzec('demo-20x48'), u, null, DZIEN);
    expect(w).toEqual({ propozycje: [], powod: 'Układ nie ma obiektów do wstawienia' });
  });

  it('układ tylko ze ścianami działowymi — nic do ustawienia na działce', () => {
    const u = uklad(PARTEROWY);
    const dzialowa = u.objects.find((o) => o.type === 'partition') as Obiekt;
    const w = propozycjeUstawienia(
      wzorzec('demo-20x48'),
      { ...u, objects: [dzialowa] },
      null,
      DZIEN,
    );
    expect(w.propozycje).toEqual([]);
    expect(w.powod).toContain('nie mieści');
  });

  it('projekt odrzucający wynik operacji — powód z komunikatem', () => {
    const p = structuredClone(wzorzec('demo-20x48'));
    const dom = p.objects[0] as Obiekt;
    dom.id = '__proto__'; // niepoprawny identyfikator: walidacja wyniku odrzuca każdą operację
    const w = propozycjeUstawienia(p, uklad(PARTEROWY), null, DZIEN);
    expect(w.propozycje).toEqual([]);
    expect(w.powod).toContain('Nie da się wstawić układu');
  });

  it('ostrzeżenia: wysokość ścian, ergonomia schodów, pomieszczenie osierocone', () => {
    const u = structuredClone(uklad(PIETROWY));
    const dom = u.objects.find((o) => o.type === 'house');
    if (dom?.type !== 'house') throw new Error('dom');
    dom.height = 6000;
    const parter = dom.floors[0];
    if (!parter?.stairs[0] || !parter.rooms[0]) throw new Error('parter');
    parter.stairs[0].risers = 8;
    parter.stairs[0].split = 4;
    parter.rooms[0].at = [50, 50];
    const o = ocena(wzorzec('demo-20x48'), u, przesuniecie(-4000, 22000));
    const rodzaje = new Set(o.ostrzezenia.map((x) => x.rodzaj));
    expect(rodzaje).toContain('wysokosc-kondygnacji');
    expect(rodzaje).toContain('pomieszczenie-osierocone');
    expect(rodzaje).toContain('schody');
  });

  it('układ bez ostrzeżeń na czystym ustawieniu', () => {
    const o = ocena(wzorzec('demo-20x48'), uklad(PIETROWY), przesuniecie(-1000, 22000));
    expect(o.ostrzezenia).toEqual([]);
  });
});
