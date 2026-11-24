import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { obrysOkapu, polacieDachu, wysokoscDachu } from '@/projekt/dach';
import type { Budynek } from '@/projekt/obiekty';
import { ukladDomu } from '@/projekt/sciany';
import { otworyPrzelotowe, scianyModelu } from '@/scena3d/budynki';
import {
  ARCHITEKTURA_BRAK,
  ARCHITEKTURA_PELNA,
  POZIOMY_JAKOSCI,
  type ArchitekturaPoziomu,
} from '@/scena3d/jakosc';
import { indeksRodzaju } from '@/scena3d/grafika/powierzchnie';
import { siatkaObiektu } from '@/scena3d/modele';
import {
  BudowniczySiatki,
  liczbaTrojkatow,
  obwiedniaBryly,
  obwiedniaSiatki,
  type SiatkaObiektu,
} from '@/scena3d/siatka';
import { BRAK_LICZB, dodajSzczegoly, oknoSwieci, opcjeSzyb } from '@/scena3d/szczegoly';
import { dodajCokol, WYSOKOSC_COKOLU, WYSUNIECIE_COKOLU } from '@/scena3d/szczegolyCokol';
import {
  dodajKomin,
  dodajRynnyIObrobki,
  okapLokalnie,
  polozenieKomina,
  skrot,
} from '@/scena3d/szczegolyDach';
import {
  dodajLampe,
  dodajOkna,
  GLEBOKOSC_RAMY,
  PROG_PARAPETU,
  SZEROKOSC_RAMY,
  WYSUNIECIE_PARAPETU,
} from '@/scena3d/szczegolyOkna';
import { wczytajTekst } from '@/zapis/plik';
import { obiekt } from './pomocnicze-modele';

/*
 * E9-10: szczegóły architektury budynków w siatce (część `szczegoly`): okna i drzwi z ramami, parapety,
 * rynny, rury spustowe, pas podokapowy, gąsiory, komin, cokół, lampa. Siatka bez szczegółów (poziom 4,
 * domyślne wywołanie) zostaje taka jak przed E9-10; obwiednia obiektu liczy się bez szczegółów.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const wzorzec = wczytajTekst(readFileSync(`${KATALOG}modele-3d.planer.json`, 'utf8'));
if (!wzorzec.ok) throw new Error(wzorzec.blad.komunikat);
const SRODEK: [number, number] = [20000, 25000];
const budynek = (id: string): Budynek => {
  const o = wzorzec.wartosc.projekt.objects.find((x) => x.id === id);
  if (!o || (o.type !== 'house' && o.type !== 'garage' && o.type !== 'outbuilding'))
    throw new Error(`brak budynku ${id}`);
  return o;
};

/** Budowniczy w milimetrach: (x, y, h) → (x, h, −y), bez skalowania — liczby czytamy wprost w mm. */
const budowniczyMm = () => new BudowniczySiatki(([x, y, h]) => [x, h, -y]);

interface ObwiedniaMm {
  min: [number, number, number];
  max: [number, number, number];
}

/** Obwiednia siatki z `budowniczyMm` w układzie lokalnym budynku (x, y, h). */
function obwiedniaLokalna(s: SiatkaObiektu): ObwiedniaMm {
  const o = obwiedniaSiatki(s);
  return { min: [o.min[0], -o.max[2], o.min[1]], max: [o.max[0], -o.min[2], o.max[1]] };
}

function zbuduj(f: (b: BudowniczySiatki) => unknown): { siatka: SiatkaObiektu; wynik: unknown } {
  const b = budowniczyMm();
  const wynik = f(b);
  return { siatka: b.zbuduj(), wynik };
}

const dom = (nad: Record<string, unknown> = {}): Budynek =>
  obiekt({
    id: 'dom-t',
    type: 'house',
    pos: [5000, 5000],
    rot: 0,
    size: [10000, 8000],
    height: 3000,
    roof: { type: 'gable', ridge: 'x', pitch: 3500, overhang: 500, windows: [] },
    walls: [],
    ...nad,
  }) as Budynek;

const okno = (id: string, at: number, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'window',
  at,
  width: 1200,
  height: 1500,
  sill: 900,
  ...extra,
});
const drzwi = (id: string, at: number, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'door',
  at,
  width: 1000,
  height: 2100,
  sill: 0,
  ...extra,
});

describe('ArchitekturaPoziomu w tabeli poziomów', () => {
  it('poziomy 0–3 dzielą jedną referencję z wszystkimi szczegółami, poziom 4 nie ma żadnych', () => {
    for (let i = 0; i < 4; i++) {
      expect(POZIOMY_JAKOSCI[i]?.architektura).toBe(ARCHITEKTURA_PELNA);
    }
    expect(Object.values(ARCHITEKTURA_PELNA).every(Boolean)).toBe(true);
    expect(POZIOMY_JAKOSCI[4]?.architektura).toBe(ARCHITEKTURA_BRAK);
    expect(Object.values(ARCHITEKTURA_BRAK).some(Boolean)).toBe(false);
  });
});

describe('siatkaObiektu: bez szczegółów jak dotąd, ze szczegółami dodatkowa część', () => {
  it('domyślnie i z ARCHITEKTURA_BRAK siatka jest identyczna i nie ma części ani liczb szczegółów', () => {
    for (const id of ['dom-1', 'dom-l', 'dom-2', 'garaz-1']) {
      const a = siatkaObiektu(budynek(id), SRODEK);
      const b = siatkaObiektu(budynek(id), SRODEK, ARCHITEKTURA_BRAK);
      expect(b).toEqual(a);
      expect(a.szczegoly).toBeUndefined();
      expect(a.czesci.map((c) => c.nazwa)).not.toContain('szczegoly');
    }
  });

  it('ze szczegółami: części ścian, dachu i szyb mają te same wierzchołki, a `szczegoly` jest dodatkiem', () => {
    for (const id of ['dom-1', 'dom-l', 'dom-2', 'garaz-1']) {
      const bez = siatkaObiektu(budynek(id), SRODEK);
      const z = siatkaObiektu(budynek(id), SRODEK, ARCHITEKTURA_PELNA);
      const nazwy = z.czesci.map((c) => c.nazwa);
      expect(nazwy.at(-1)).toBe('szczegoly');
      for (const c of bez.czesci) {
        const druga = z.czesci.find((x) => x.nazwa === c.nazwa);
        expect(druga?.liczba, `${id}/${c.nazwa}`).toBe(c.liczba);
        const a = bez.pozycje.slice(c.od * 9, (c.od + c.liczba) * 9);
        const b = z.pozycje.slice((druga?.od ?? 0) * 9, ((druga?.od ?? 0) + c.liczba) * 9);
        expect(b, `${id}/${c.nazwa}`).toEqual(a);
      }
      expect(liczbaTrojkatow(z)).toBeGreaterThan(liczbaTrojkatow(bez));
    }
  });

  it('obwiednia bryły (bez szczegółów) = obwiednia siatki bez szczegółów, a szczegóły ją przekraczają', () => {
    for (const id of ['dom-1', 'dom-l', 'dom-2', 'garaz-1']) {
      const bez = obwiedniaSiatki(siatkaObiektu(budynek(id), SRODEK));
      const z = siatkaObiektu(budynek(id), SRODEK, ARCHITEKTURA_PELNA);
      expect(obwiedniaBryly(z), id).toEqual(bez);
      const pelna = obwiedniaSiatki(z);
      const wykracza = [0, 1, 2].some(
        (k) =>
          (pelna.min[k] as number) < (bez.min[k] as number) - 1e-6 ||
          (pelna.max[k] as number) > (bez.max[k] as number) + 1e-6,
      );
      // Garaż z płaskim dachem: okap 200 mm przekracza cokół (20 mm), więc obwiednia pełna = bryły.
      expect(wykracza, `${id}: szczegóły wystają poza bryłę`).toBe(id !== 'garaz-1');
    }
  });

  it('budżet trójkątów: budynek ze szczegółami ≤ 900 trójkątów (przyrost ≤ 700), wzorzec w całości ≤ 1500', () => {
    let suma = 0;
    for (const id of ['dom-1', 'dom-l', 'dom-2', 'garaz-1']) {
      const bez = liczbaTrojkatow(siatkaObiektu(budynek(id), SRODEK));
      const z = liczbaTrojkatow(siatkaObiektu(budynek(id), SRODEK, ARCHITEKTURA_PELNA));
      expect(z - bez, id).toBeLessThanOrEqual(700);
      expect(z, id).toBeLessThanOrEqual(900);
      suma += z;
    }
    expect(suma).toBeLessThanOrEqual(1500);
  });

  it('liczby elementów wzorca: dom dwuspadowy, jednospadowy L, czterospadowy, garaż z dachem płaskim', () => {
    const liczby = (id: string) =>
      siatkaObiektu(budynek(id), SRODEK, ARCHITEKTURA_PELNA).szczegoly as Record<string, number>;
    expect(liczby('dom-1')).toEqual({
      okna: 1,
      drzwi: 1,
      parapety: 1,
      rynny: 2,
      rury: 2,
      obrobki: 2,
      gasiory: 1,
      kominy: 1,
      cokol: 5,
      lampy: 1,
      oknaSwiecace: 1,
    });
    expect(liczby('dom-l')).toMatchObject({ rynny: 1, rury: 1, obrobki: 1, gasiory: 0, kominy: 1 });
    expect(liczby('dom-2')).toMatchObject({ rynny: 4, rury: 4, obrobki: 4, gasiory: 5, kominy: 1 });
    // Dach płaski: bez rynien i komina, ale z cokołem (garaż nie ma też lampy).
    expect(liczby('garaz-1')).toMatchObject({
      rynny: 0,
      rury: 0,
      obrobki: 0,
      gasiory: 0,
      kominy: 0,
    });
    expect(liczby('garaz-1').cokol).toBeGreaterThan(0);
    expect(liczby('garaz-1').lampy).toBe(0);
  });

  it('każdy element włącza własne pole: wyłączone zostawia resztę', () => {
    const dane = (a: Partial<ArchitekturaPoziomu>) =>
      siatkaObiektu(budynek('dom-1'), SRODEK, { ...ARCHITEKTURA_BRAK, ...a }).szczegoly;
    expect(dane({ okna: true })).toMatchObject({
      okna: 1,
      parapety: 1,
      rynny: 0,
      kominy: 0,
      cokol: 0,
    });
    expect(dane({ rynny: true })).toMatchObject({
      okna: 0,
      rynny: 2,
      rury: 2,
      kominy: 0,
      cokol: 0,
    });
    expect(dane({ komin: true })).toMatchObject({ okna: 0, rynny: 0, kominy: 1, cokol: 0 });
    expect(dane({ cokol: true })).toMatchObject({ okna: 0, rynny: 0, kominy: 0, cokol: 5 });
    expect(dane({ swiatloNocne: true })).toMatchObject({ okna: 0, lampy: 1, oknaSwiecace: 1 });
    // Wszystkie pola wyłączone (poziom 4): ani trójkątów, ani liczb szczegółów.
    expect(dane({})).toBeUndefined();
    const tylko = (a: Partial<ArchitekturaPoziomu>) =>
      liczbaTrojkatow(siatkaObiektu(budynek('dom-1'), SRODEK, { ...ARCHITEKTURA_BRAK, ...a }));
    const bez = liczbaTrojkatow(siatkaObiektu(budynek('dom-1'), SRODEK));
    expect(tylko({ okna: true })).toBeGreaterThan(bez);
    expect(tylko({ rynny: true })).toBeGreaterThan(bez);
    expect(tylko({ komin: true })).toBeGreaterThan(bez);
    expect(tylko({ cokol: true })).toBeGreaterThan(bez);
    expect(tylko({ swiatloNocne: true })).toBeGreaterThan(bez);
  });

  it('garaż i budynek gospodarczy nie mają komina ani lampy, mają rynny i cokół', () => {
    const g = siatkaObiektu(
      obiekt({
        id: 'garaz-t',
        type: 'garage',
        pos: [1000, 1000],
        rot: 0,
        size: [6000, 4000],
        height: 2500,
        roof: { type: 'gable', ridge: 'x', pitch: 2500, overhang: 300, windows: [] },
        walls: [{ side: 0, openings: [drzwi('d', 1000, { width: 2400 })] }],
      }),
      [0, 0],
      ARCHITEKTURA_PELNA,
    );
    expect(g.szczegoly).toMatchObject({ kominy: 0, lampy: 0, rynny: 2, drzwi: 1 });
    expect(g.szczegoly?.cokol).toBeGreaterThan(0);
  });
});

describe('opcjeSzyb i oknoSwieci', () => {
  it('bez okien i światła nocnego nie ma opcji; z oknami — ciemne szkło; ze światłem — świecące rodzaje', () => {
    const b = dom();
    expect(opcjeSzyb(b, ARCHITEKTURA_BRAK)).toBeUndefined();
    const ciemne = opcjeSzyb(b, { ...ARCHITEKTURA_BRAK, okna: true });
    expect(ciemne?.swieci(0)).toBe(false);
    const swiece = opcjeSzyb(b, { ...ARCHITEKTURA_BRAK, swiatloNocne: true });
    expect(swiece?.swieci(0)).toBe(true);
    expect(swiece?.kolor).not.toEqual(ciemne?.kolor);
  });

  it('dwa pierwsze okna świecą zawsze, dalej deterministycznie z id (co najmniej jedno z trzech świeci)', () => {
    expect(oknoSwieci('x', 0)).toBe(true);
    expect(oknoSwieci('x', 1)).toBe(true);
    for (const id of ['dom-1', 'dom-2', 'a', 'budynek-gospodarczy-3']) {
      const ciag = Array.from({ length: 30 }, (_, i) => oknoSwieci(id, i));
      expect(ciag).toEqual(Array.from({ length: 30 }, (_, i) => oknoSwieci(id, i)));
      for (let i = 2; i < 28; i++) expect(ciag.slice(i, i + 3).some(Boolean)).toBe(true);
      expect(ciag.some((x) => !x)).toBe(true);
    }
    expect(skrot('dom-1')).toBe(skrot('dom-1'));
    expect(skrot('dom-1')).not.toBe(skrot('dom-2'));
  });

  it('szyby okien świecących mają rodzaj `szklo-swiatlo`, pozostałe `szklo` (obie strony szyby)', () => {
    const b = dom({
      walls: [
        {
          side: 0,
          openings: [okno('o1', 500), okno('o2', 2500), okno('o3', 4500), okno('o4', 6500)],
        },
      ],
    });
    const s = siatkaObiektu(b, [0, 0], ARCHITEKTURA_PELNA);
    const szyby = s.czesci.find((c) => c.nazwa === 'szyby');
    expect(szyby?.liczba).toBe(4 * 4); // po cztery trójkąty na okno (obie strony)
    const indeks = (i: number) => s.powierzchnie[(szyby?.od ?? 0) * 3 + i * 12] as number;
    const oczekiwane = [0, 1, 2, 3].map((i) =>
      indeksRodzaju(oknoSwieci('dom-t', i) ? 'szklo-swiatlo' : 'szklo'),
    );
    expect([0, 1, 2, 3].map(indeks)).toEqual(oczekiwane);
    for (let i = 0; i < 4; i++) {
      // Wszystkie 12 wierzchołków okna ma ten sam rodzaj.
      for (let v = 0; v < 12; v++) {
        expect(s.powierzchnie[(szyby?.od ?? 0) * 3 + i * 12 + v]).toBe(oczekiwane[i]);
      }
    }
    expect(s.szczegoly?.oknaSwiecace).toBe(
      oczekiwane.filter((r) => r === indeksRodzaju('szklo-swiatlo')).length,
    );
    // Bez światła nocnego (poziom z samymi oknami) wszystkie szyby są zwykłym szkłem.
    const ciemne = siatkaObiektu(b, [0, 0], { ...ARCHITEKTURA_BRAK, okna: true });
    const cs = ciemne.czesci.find((c) => c.nazwa === 'szyby');
    for (let v = 0; v < 48; v++) {
      expect(ciemne.powierzchnie[(cs?.od ?? 0) * 3 + v]).toBe(indeksRodzaju('szklo'));
    }
  });
});

describe('okna i drzwi', () => {
  const b = dom({
    walls: [
      { side: 0, openings: [okno('o1', 1000), drzwi('d1', 4000), okno('o2', 6000, { sill: 100 })] },
      { side: 1, openings: [okno('o3', 1000)] },
    ],
  });

  it('liczy okna, drzwi i parapety (parapet tylko, gdy dolna krawędź ≥ PROG_PARAPETU)', () => {
    const sciany = scianyModelu(b) ?? [];
    const { wynik } = zbuduj((bld) => dodajOkna(bld, b, sciany));
    expect(wynik).toEqual({ okna: 3, drzwi: 1, parapety: 2, lampy: 0 });
    expect(PROG_PARAPETU).toBeGreaterThan(100);
  });

  it('rama okna: w płaszczyźnie szyby (połowa grubości ściany), grubość profilu, w obrysie otworu', () => {
    const wBok1 = dom({ walls: [{ side: 0, openings: [okno('o1', 1000)] }] });
    const { siatka } = zbuduj((bld) => dodajOkna(bld, wBok1, scianyModelu(wBok1) ?? []));
    const o = obwiedniaLokalna(siatka);
    // Ściana 0 (y = 0, normalna na −y), grubość 400: szyba 200 mm w głąb; rama ± GLEBOKOSC_RAMY / 2.
    // Parapet wystaje przed lico (y < 0) o WYSUNIECIE_PARAPETU.
    expect(o.min[0]).toBeCloseTo(1000 - 30, 3); // zwis parapetu
    expect(o.max[0]).toBeCloseTo(2200 + 30, 3);
    expect(o.min[1]).toBeCloseTo(-WYSUNIECIE_PARAPETU, 3);
    expect(o.max[1]).toBeCloseTo(200 + GLEBOKOSC_RAMY / 2, 3);
    expect(o.min[2]).toBeCloseTo(900 - 8 - 14, 3); // spód parapetu
    expect(o.max[2]).toBeCloseTo(2400, 3);
    // Profil ramy nie przekracza otworu: szerokość pręta ≤ SZEROKOSC_RAMY.
    expect(SZEROKOSC_RAMY).toBe(60);
  });

  it('parapet jest klinem z blachy: 10 trójkątów, spadek na zewnątrz, zwis 30 mm po bokach', () => {
    const jedno = dom({ walls: [{ side: 0, openings: [okno('o1', 1000)] }] });
    const sciany = scianyModelu(jedno) ?? [];
    const razem = zbuduj((bld) => dodajOkna(bld, jedno, sciany)).siatka;
    const bezParapetu = dom({ walls: [{ side: 0, openings: [okno('o1', 1000, { sill: 100 })] }] });
    const ramy = zbuduj((bld) =>
      dodajOkna(bld, bezParapetu, scianyModelu(bezParapetu) ?? []),
    ).siatka;
    expect(liczbaTrojkatow(razem) - liczbaTrojkatow(ramy)).toBe(10);
  });

  it('okno przy narożniku: zwis parapetu jest przycięty do długości ściany', () => {
    const przyNaroznik = dom({ walls: [{ side: 0, openings: [okno('o1', 0, { width: 1000 })] }] });
    const { siatka } = zbuduj((bld) =>
      dodajOkna(bld, przyNaroznik, scianyModelu(przyNaroznik) ?? []),
    );
    expect(obwiedniaLokalna(siatka).min[0]).toBeGreaterThanOrEqual(0 - 1e-6);
  });

  it('ościeżnica drzwi: słupki, nadproże i próg (24 trójkąty bez parapetu), drzwi do ziemi', () => {
    const d = dom({ walls: [{ side: 2, openings: [drzwi('d1', 2000)] }] });
    const { siatka, wynik } = zbuduj((bld) => dodajOkna(bld, d, scianyModelu(d) ?? []));
    expect(wynik).toMatchObject({ okna: 0, drzwi: 1, parapety: 0 });
    const o = obwiedniaLokalna(siatka);
    expect(o.min[2]).toBeCloseTo(0, 6);
    expect(o.max[2]).toBeCloseTo(2100, 3);
    // Nadproże, dwa słupki i próg: po trzy ścianki (przód, tył, krawędź od strony otworu) = 4 × 6.
    expect(liczbaTrojkatow(siatka)).toBe(24);
  });

  it('otwór mniejszy niż rama (wąski, niski) nie psuje siatki', () => {
    const maly = dom({
      walls: [{ side: 0, openings: [okno('o1', 1000, { width: 120, height: 100, sill: 1200 })] }],
    });
    const { siatka } = zbuduj((bld) => dodajOkna(bld, maly, scianyModelu(maly) ?? []));
    expect(liczbaTrojkatow(siatka)).toBeGreaterThan(0);
    const wszystkie = Array.from(siatka.pozycje);
    expect(wszystkie.every(Number.isFinite)).toBe(true);
  });

  it('kształt bez linii wewnętrznej (wąskie skrzydło) nie ma okien ani drzwi, ma rynny i cokół', () => {
    const waski = dom({ size: [10000, 700] });
    expect(scianyModelu(waski)).toBeNull();
    const s = siatkaObiektu(waski, [0, 0], ARCHITEKTURA_PELNA);
    expect(s.szczegoly).toMatchObject({ okna: 0, drzwi: 0, lampy: 0 });
    expect(s.szczegoly?.rynny).toBeGreaterThan(0);
    expect(s.szczegoly?.cokol).toBeGreaterThan(0);
  });
});

describe('lampa przy drzwiach', () => {
  it('stoi po prawej stronie otworu (z zewnątrz), nad ziemią, w odległości 350 mm od otworu', () => {
    const b = dom({ walls: [{ side: 2, openings: [drzwi('d1', 2000)] }] });
    const sciany = scianyModelu(b) ?? [];
    const { siatka, wynik } = zbuduj((bld) => dodajLampe(bld, sciany));
    expect(wynik).toBe(1);
    const o = obwiedniaLokalna(siatka);
    // Ściana 2 (y = 8000, kierunek −x, normalna +y): „prawa strona” patrząc z zewnątrz to większe `at`.
    // `at` mierzone od początku boku (x = 10000), więc w x maleje: lampa jest w x < 10000 − 3000.
    expect(o.max[0]).toBeCloseTo(10000 - (2000 + 1000 + 350) + 80, 3);
    expect(o.min[0]).toBeCloseTo(10000 - (2000 + 1000 + 350) - 80, 3);
    expect(o.min[1]).toBeCloseTo(8000, 3);
    expect(o.max[1]).toBeGreaterThan(8000);
    expect(o.min[2]).toBeGreaterThan(1500);
    expect(o.max[2]).toBeLessThanOrEqual(2100);
  });

  it('gdy po prawej brak miejsca — po lewej; gdy nigdzie — brak lampy; bez drzwi — brak lampy', () => {
    const doKonca = dom({ walls: [{ side: 2, openings: [drzwi('d1', 8500)] }] });
    const jestLewa = zbuduj((bld) => dodajLampe(bld, scianyModelu(doKonca) ?? []));
    expect(jestLewa.wynik).toBe(1);
    expect(obwiedniaLokalna(jestLewa.siatka).min[0]).toBeGreaterThan(10000 - 8500);
    const calaSciana = dom({
      size: [2000, 8000],
      walls: [{ side: 2, openings: [drzwi('d1', 400, { width: 1200 })] }],
    });
    expect(zbuduj((bld) => dodajLampe(bld, scianyModelu(calaSciana) ?? [])).wynik).toBe(0);
    const bezDrzwi = dom({ walls: [{ side: 0, openings: [okno('o1', 1000)] }] });
    expect(zbuduj((bld) => dodajLampe(bld, scianyModelu(bezDrzwi) ?? [])).wynik).toBe(0);
  });

  it('lampa nie nachodzi na sąsiedni otwór: okno po prawej → lampa po lewej', () => {
    const b = dom({
      walls: [{ side: 2, openings: [okno('o1', 600), drzwi('d1', 2500), okno('o2', 3800)] }],
    });
    const w = zbuduj((bld) => dodajLampe(bld, scianyModelu(b) ?? []));
    expect(w.wynik).toBe(1);
  });

  it('lampa ma rodzaj powierzchni `lampa` (część korpusu) i daszek z ramy', () => {
    const b = dom({ walls: [{ side: 2, openings: [drzwi('d1', 2000)] }] });
    const { siatka } = zbuduj((bld) => dodajLampe(bld, scianyModelu(b) ?? []));
    expect(new Set(siatka.powierzchnie).size).toBe(2);
  });
});

describe('okap, rynny, rury, obróbki, gąsiory', () => {
  it('okapLokalnie = obrysOkapu przeliczony z układu działki (prostokąt, L, obrót 30°, okap 0)', () => {
    const przypadki = [
      dom(),
      dom({ rot: 3000, pos: [3000, 4000] }),
      budynek('dom-l'),
      dom({ roof: { type: 'gable', ridge: 'x', pitch: 3500, overhang: 0, windows: [] } }),
      obiekt({
        ...budynek('dom-l'),
        roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
      }) as Budynek,
    ];
    for (const b of przypadki) {
      const { naDzialke } = ukladDomu(b);
      const lokalny = okapLokalnie(b).map(naDzialke);
      const z_projektu = obrysOkapu(b);
      expect(lokalny).toHaveLength(z_projektu.length);
      lokalny.forEach((p, i) => {
        expect(p[0]).toBeCloseTo((z_projektu[i] as [number, number])[0], 6);
        expect(p[1]).toBeCloseTo((z_projektu[i] as [number, number])[1], 6);
      });
    }
  });

  it('dach dwuspadowy: dwie rynny z końcami na obrysie okapu, zawieszone pod krawędzią pokrycia', () => {
    const b = dom();
    const { siatka, wynik } = zbuduj((bld) => dodajRynnyIObrobki(bld, b));
    expect(wynik).toEqual({ rynny: 2, rury: 2, obrobki: 2, gasiory: 1 });
    const o = obwiedniaLokalna(siatka);
    // Okap: x ∈ [−500, 10500], y ∈ [−500, 8500]; rynny wystają o promień + odstęp + promień poza okap.
    expect(o.min[0]).toBeGreaterThanOrEqual(-500 - 1e-6);
    expect(o.max[0]).toBeLessThanOrEqual(10500 + 1e-6);
    expect(o.min[1]).toBeLessThan(-500 - 100);
    expect(o.max[1]).toBeGreaterThan(8500 + 100);
    expect(o.min[2]).toBeCloseTo(0, 6); // rura spustowa do ziemi
  });

  it('spód rynny leży poniżej okapu pokrycia i wyżej niż 600 mm; rura stoi przed ścianą', () => {
    const b = dom();
    const { siatka } = zbuduj((bld) => dodajRynnyIObrobki(bld, b));
    const spodOkapu = wysokoscDachu(b, [5000, -500]);
    // Najniższy punkt nad ziemią wśród wierzchołków rynny (z > 0) — dno rynny.
    let dno = Infinity;
    for (let i = 0; i < siatka.pozycje.length; i += 3) {
      const h = siatka.pozycje[i + 1] as number;
      if (h > 1500) dno = Math.min(dno, h);
    }
    expect(dno).toBeLessThan(spodOkapu + 200);
    expect(dno).toBeGreaterThan(600);
  });

  it('dach czterospadowy: cztery rynny, rury i obróbki; pięć gąsiorów (kalenica i cztery naroża)', () => {
    const b = dom({ roof: { type: 'hip', pitch: 3500, overhang: 500, windows: [] } });
    const { wynik } = zbuduj((bld) => dodajRynnyIObrobki(bld, b));
    expect(wynik).toEqual({ rynny: 4, rury: 4, obrobki: 4, gasiory: 5 });
  });

  it('dach namiotowy (kwadrat): cztery gąsiory, bez kalenicy', () => {
    const b = dom({
      size: [8000, 8000],
      roof: { type: 'hip', pitch: 3500, overhang: 500, windows: [] },
    });
    expect(zbuduj((bld) => dodajRynnyIObrobki(bld, b)).wynik).toMatchObject({
      rynny: 4,
      gasiory: 4,
    });
  });

  it('dach jednospadowy: jedna rynna, bez gąsiorów; płaski: nic', () => {
    const jedno = dom({ roof: { type: 'shed', fall: 0, pitch: 1500, overhang: 500, windows: [] } });
    expect(zbuduj((bld) => dodajRynnyIObrobki(bld, jedno)).wynik).toEqual({
      rynny: 1,
      rury: 1,
      obrobki: 1,
      gasiory: 0,
    });
    const plaski = dom({ roof: { type: 'flat', pitch: 0, overhang: 300, windows: [] } });
    const w = zbuduj((bld) => dodajRynnyIObrobki(bld, plaski));
    expect(w.wynik).toEqual({ rynny: 0, rury: 0, obrobki: 0, gasiory: 0 });
    expect(liczbaTrojkatow(w.siatka)).toBe(0);
  });

  it('okap bez wysunięcia (overhang 0): rynna i rura bez kolanka', () => {
    const b = dom({ roof: { type: 'gable', ridge: 'x', pitch: 3500, overhang: 0, windows: [] } });
    const w = zbuduj((bld) => dodajRynnyIObrobki(bld, b));
    expect(w.wynik).toMatchObject({ rynny: 2, rury: 2 });
  });

  it('rura spustowa przy końcu ściany przechodzi na początek, gdy tam otwór; bez miejsca — brak rury', () => {
    const koniecZajety = dom({
      walls: [{ side: 0, openings: [okno('o', 8700, { width: 1200 })] }],
    });
    const koniecI_poczatek = dom({
      walls: [
        { side: 0, openings: [okno('o1', 100, { width: 800 }), okno('o2', 9100, { width: 800 })] },
      ],
    });
    const rury = (b: Budynek) =>
      (zbuduj((bld) => dodajRynnyIObrobki(bld, b)).wynik as { rury: number }).rury;
    expect(rury(dom())).toBe(2);
    expect(rury(koniecZajety)).toBe(2);
    expect(rury(koniecI_poczatek)).toBe(1);
  });

  it('rynna za nisko (stromy dach, okap tuż nad ziemią) jest pomijana razem z rurą', () => {
    const b = dom({
      height: 800,
      roof: { type: 'gable', ridge: 'x', pitch: 6000, overhang: 1200, windows: [] },
    });
    const w = zbuduj((bld) => dodajRynnyIObrobki(bld, b));
    expect((w.wynik as { rynny: number }).rynny).toBeLessThan(2);
  });

  it('kolanko poniżej 300 mm od ziemi: brak rury, rynna zostaje', () => {
    const b = dom({
      height: 1000,
      roof: { type: 'gable', ridge: 'x', pitch: 1500, overhang: 1500, windows: [] },
    });
    const w = zbuduj((bld) => dodajRynnyIObrobki(bld, b)).wynik as { rynny: number; rury: number };
    expect(w.rynny).toBe(2);
    expect(w.rury).toBe(0);
  });

  it('pas podokapowy przy dachu czterospadowym jest przycięty na narożach (krótszy niż okap)', () => {
    const hip = dom({ roof: { type: 'hip', pitch: 3500, overhang: 500, windows: [] } });
    const gable = dom();
    const tr = (b: Budynek) => liczbaTrojkatow(zbuduj((bld) => dodajRynnyIObrobki(bld, b)).siatka);
    expect(tr(hip)).toBeGreaterThan(tr(gable));
  });

  it('małe naroże (krótka krawędź narożna) nie daje gąsiora', () => {
    // Kalenica dachu czterospadowego o szerokości ≈ długości: kalenica 50 mm (krótsza niż 100 mm).
    const b = dom({
      size: [8050, 8000],
      roof: { type: 'hip', pitch: 3500, overhang: 0, windows: [] },
    });
    const w = zbuduj((bld) => dodajRynnyIObrobki(bld, b)).wynik as { gasiory: number };
    expect(w.gasiory).toBe(4); // kalenica 50 mm nie dostaje gąsiora, naroża tak
  });
});

describe('komin', () => {
  it('jeden komin nad kalenicą domu dwuspadowego, deterministyczny z id, w obrysie okapu', () => {
    const b = dom();
    const u = polozenieKomina(b);
    expect(u).not.toBeNull();
    expect(polozenieKomina(b)).toEqual(u);
    expect(u?.srodek[1]).toBeCloseTo(4000, 6); // kalenica w połowie głębokości
    expect(u?.srodek[0]).toBeGreaterThan(0);
    expect(u?.srodek[0]).toBeLessThan(10000);
    const inny = polozenieKomina(dom({ id: 'dom-inny-id' }));
    const x = (p: typeof u) => p?.srodek[0];
    // Różne id → (prawie zawsze) inne położenie; pewnie różne dla tych dwóch id.
    expect(x(inny)).not.toBeCloseTo(x(u) as number, 3);
  });

  it('komin: 1 dla dachu spadzistego (dwu-, cztero-, jednospadowego), 0 dla płaskiego', () => {
    const roofs = [
      { type: 'gable', ridge: 'x', pitch: 3500, overhang: 500, windows: [] },
      { type: 'gable', ridge: 'y', pitch: 3500, overhang: 500, windows: [] },
      { type: 'hip', pitch: 3500, overhang: 500, windows: [] },
      { type: 'shed', fall: 0, pitch: 1500, overhang: 500, windows: [] },
      { type: 'flat', pitch: 0, overhang: 500, windows: [] },
    ];
    const wyniki = roofs.map((roof) => zbuduj((bld) => dodajKomin(bld, dom({ roof }))).wynik);
    expect(wyniki).toEqual([1, 1, 1, 1, 0]);
  });

  it('dach namiotowy: komin na wierzchołku; kalenica krótsza niż 1200 mm → środek kalenicy', () => {
    const namiot = dom({
      size: [8000, 8000],
      roof: { type: 'hip', pitch: 3500, overhang: 500, windows: [] },
    });
    expect(polozenieKomina(namiot)?.srodek).toEqual([4000, 4000]);
    const krotka = dom({
      size: [8600, 8000],
      roof: { type: 'hip', pitch: 3500, overhang: 0, windows: [] },
    });
    const u = polozenieKomina(krotka);
    expect(u?.srodek[1]).toBeCloseTo(4000, 6);
    expect(u?.srodek[0]).toBeCloseTo(4300, 6); // środek kalenicy 4000…4600
  });

  it('komin omija okna dachowe: przesuwa się wzdłuż kalenicy albo znika, gdy nie ma miejsca', () => {
    const okienko = (x: number, y: number, w = 800, h = 800) => ({
      id: `d-${x}-${y}`,
      pos: [x, y],
      size: [w, h],
    });
    const wolne = dom();
    const pozycja = polozenieKomina(wolne)?.srodek as [number, number];
    // Okno dachowe tuż pod miejscem komina (przy kalenicy: y ≈ 4000 → okno na połaci y 3000–3800).
    const blokujace = dom({
      roof: {
        type: 'gable',
        ridge: 'x',
        pitch: 3500,
        overhang: 500,
        windows: [okienko(pozycja[0] - 400, 3000)],
      },
    });
    const przesuniete = polozenieKomina(blokujace)?.srodek;
    expect(przesuniete).toBeDefined();
    expect(przesuniete).not.toEqual(pozycja);
    // Okna wzdłuż całej kalenicy (po obu połaciach przy kalenicy) zostawiają komin bez miejsca.
    const zajeteWszystko = dom({
      roof: {
        type: 'gable',
        ridge: 'x',
        pitch: 3500,
        overhang: 500,
        windows: [okienko(500, 3000, 4500, 800), okienko(5000, 3000, 4500, 800)],
      },
    });
    expect(polozenieKomina(zajeteWszystko)).toBeNull();
    expect(zbuduj((bld) => dodajKomin(bld, zajeteWszystko)).wynik).toBe(0);
  });

  it('komin znika, gdy przekrój nie mieści się w obrysie okapu (płytki dach jednospadowy)', () => {
    const plytki = dom({
      size: [10000, 1000],
      roof: { type: 'shed', fall: 0, pitch: 1500, overhang: 0, windows: [] },
    });
    expect(polozenieKomina(plytki)).toBeNull();
    expect(zbuduj((bld) => dodajKomin(bld, plytki)).wynik).toBe(0);
  });

  it('komin: trzon z cegły ponad kalenicą (700 mm) z czapką; wpuszczony w pokrycie', () => {
    const b = dom();
    const { siatka } = zbuduj((bld) => dodajKomin(bld, b));
    const o = obwiedniaLokalna(siatka);
    const kalenica = wysokoscDachu(b, [5000, 4000]) + 200;
    expect(o.max[2]).toBeCloseTo(kalenica + 700 + 70, 3);
    expect(o.min[2]).toBeLessThan(kalenica - 100);
    expect(o.max[0] - o.min[0]).toBeCloseTo(600, 3); // czapka 600 × 600
    expect(o.max[1] - o.min[1]).toBeCloseTo(600, 3);
    // trzon (4 ścianki) + czapka (5 ścianek bez wierzchu) + wierzch (4 trapezy) + dno otworu = 8 + 10 + 8 + 2
    expect(liczbaTrojkatow(siatka)).toBe(28);
  });

  it('komin w domu obróconym o 45° ma przekrój wzdłuż kalenicy (obrót z układu lokalnego)', () => {
    const b = dom({ rot: 4500 });
    expect(zbuduj((bld) => dodajKomin(bld, b)).wynik).toBe(1);
  });
});

describe('cokół', () => {
  it('pas 300 mm wysunięty o 20 mm przed lico; odcinki: ściany + podział w drzwiach', () => {
    const bez = dom();
    const w = zbuduj((bld) => dodajCokol(bld, bez));
    expect(w.wynik).toBe(4);
    const o = obwiedniaLokalna(w.siatka);
    expect(o.min[0]).toBeCloseTo(-WYSUNIECIE_COKOLU, 6);
    expect(o.max[0]).toBeCloseTo(10000 + WYSUNIECIE_COKOLU, 6);
    expect(o.min[1]).toBeCloseTo(-WYSUNIECIE_COKOLU, 6);
    expect(o.max[1]).toBeCloseTo(8000 + WYSUNIECIE_COKOLU, 6);
    expect(o.min[2]).toBeCloseTo(0, 6);
    expect(o.max[2]).toBeCloseTo(WYSOKOSC_COKOLU, 6);
    // 4 ściany × (przód + półka) = 16 trójkątów, ostre naroża bez czół.
    expect(liczbaTrojkatow(w.siatka)).toBe(16);
  });

  it('drzwi (dolna krawędź < 300 mm) przerywają cokół i dostają czoła; okno nie', () => {
    const zDrzwiami = dom({ walls: [{ side: 0, openings: [drzwi('d1', 4000)] }] });
    const w = zbuduj((bld) => dodajCokol(bld, zDrzwiami));
    expect(w.wynik).toBe(5);
    // dwa dodatkowe czoła (2 trójkąty każde) + dodatkowy odcinek (przód + półka = 4) = 16 + 4 + 4 = 24
    expect(liczbaTrojkatow(w.siatka)).toBe(24);
    const zOknem = dom({ walls: [{ side: 0, openings: [okno('o1', 4000)] }] });
    expect(zbuduj((bld) => dodajCokol(bld, zOknem)).wynik).toBe(4);
    // Nad przerwą (x ∈ 4000…5000) nie ma trójkątów cokołu.
    for (let i = 0; i < w.siatka.pozycje.length; i += 3) {
      const x = w.siatka.pozycje[i] as number;
      const y = -(w.siatka.pozycje[i + 2] as number);
      if (Math.abs(y + WYSUNIECIE_COKOLU) < 1e-6 || Math.abs(y) < 1e-6) {
        expect(x > 4000 + 1e-6 && x < 5000 - 1e-6 && Math.abs(y + 20) < 1e-6).toBe(false);
      }
    }
  });

  it('kilka drzwi na jednej ścianie: przerwa przy każdych, dla stykających się drzwi jedna', () => {
    const rozdzielne = dom({
      walls: [{ side: 0, openings: [drzwi('d2', 6000), drzwi('d1', 1000)] }],
    });
    expect(zbuduj((bld) => dodajCokol(bld, rozdzielne)).wynik).toBe(6);
    const stykajace = dom({
      walls: [{ side: 0, openings: [drzwi('d1', 1000), drzwi('d2', 2000)] }],
    });
    expect(zbuduj((bld) => dodajCokol(bld, stykajace)).wynik).toBe(5);
  });

  it('drzwi przy samym narożniku: cokół zaczyna się za otworem, a przed nim zostaje tylko wysunięcie', () => {
    const b = dom({ walls: [{ side: 0, openings: [drzwi('d1', 0)] }] });
    expect(zbuduj((bld) => dodajCokol(bld, b)).wynik).toBe(5);
    const doKonca = dom({ walls: [{ side: 0, openings: [drzwi('d1', 9000)] }] });
    expect(zbuduj((bld) => dodajCokol(bld, doKonca)).wynik).toBe(5);
  });

  it('obrys L (naroża wklęsłe), obrót 30°: cokół otacza budynek, nie wychodzi dalej niż 20 mm', () => {
    const l = budynek('dom-l');
    const w = zbuduj((bld) => dodajCokol(bld, l));
    expect(w.wynik).toBeGreaterThanOrEqual(6);
    const o = obwiedniaLokalna(w.siatka);
    expect(o.min[0]).toBeGreaterThanOrEqual(-WYSUNIECIE_COKOLU - 1e-6);
    expect(o.max[0]).toBeLessThanOrEqual(12000 + WYSUNIECIE_COKOLU + 1e-6);
    expect(o.max[1]).toBeLessThanOrEqual(10000 + WYSUNIECIE_COKOLU + 1e-6);
    const obrocony = dom({ rot: 3000 });
    expect(zbuduj((bld) => dodajCokol(bld, obrocony)).wynik).toBe(4);
  });

  it('obrys, którego odsunięcie nie jest wielokątem prostym, nie dostaje cokołu', () => {
    const b = obiekt({
      id: 'dom-wcieta',
      type: 'house',
      pos: [0, 0],
      rot: 0,
      size: [10000, 10000],
      outline: [
        [0, 0],
        [10000, 0],
        [10000, 10000],
        [5010, 10000],
        [5010, 2000],
        [4990, 2000],
        [4990, 10000],
        [0, 10000],
      ],
      height: 3000,
      roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
      walls: [],
    }) as Budynek;
    expect(zbuduj((bld) => dodajCokol(bld, b)).wynik).toBe(0);
  });
});

describe('dodajSzczegoly', () => {
  it('bez linii wewnętrznej nie ma okien i lampy, a `oknaSwiecace` liczy tylko okna przelotowe', () => {
    const b = dom({ walls: [{ side: 0, openings: [okno('o1', 1000), okno('o2', 3000)] }] });
    const wynik = zbuduj((bld) => dodajSzczegoly(bld, b, ARCHITEKTURA_PELNA)).wynik as Record<
      string,
      number
    >;
    expect(wynik['okna']).toBe(2);
    expect(wynik['oknaSwiecace']).toBe(2);
    expect(otworyPrzelotowe(b)).toHaveLength(2);
    // Domyślne ustawienie to brak szczegółów.
    expect(zbuduj((bld) => dodajSzczegoly(bld, b)).wynik).toEqual({ ...BRAK_LICZB });
  });

  it('polacie dachu: wysokość spodu w okapie jest niższa niż w kalenicy (rynna wisi na okapie)', () => {
    const b = dom();
    const p = polacieDachu(b);
    expect(p).toHaveLength(2);
    expect(wysokoscDachu(b, [5000, -500])).toBeLessThan(wysokoscDachu(b, [5000, 4000]));
  });
});
