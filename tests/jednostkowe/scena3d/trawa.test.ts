import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { odlegloscOdBrzegu, polozeniePunktu } from '@/geometria/wielokat';
import { rzutObiektu, type ObiektProstokatny } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';
import {
  maksKepek,
  MARGINES_GRANICY,
  MARGINES_LINII,
  MARGINES_OBIEKTU,
  RozmieszczenieTrawy,
  siatkaKepki,
  ZDZBLA_W_KEPCE,
} from '@/scena3d/grafika/trawa';
import { obiekt } from './pomocnicze-modele';

const DZIALKA: Punkt[] = [
  [0, 0],
  [30_000, 0],
  [30_000, 20_000],
  [0, 20_000],
];
const KOMORKA = 450;

const dom = obiekt({
  id: 'dom',
  type: 'house',
  pos: [8000, 6000],
  rot: 0,
  size: [8000, 6000],
  height: 6000,
  roof: { type: 'gable', ridge: 'x', pitch: 3500, overhang: 500, windows: [] },
  walls: [],
});
const taras = obiekt({
  id: 'taras',
  type: 'terrace',
  pos: [18_000, 6000],
  rot: 3000,
  size: [4000, 3000],
  elevation: 100,
});
const drzewo = obiekt({
  id: 'drzewo',
  type: 'tree',
  pos: [4000, 12_000],
  rot: 0,
  size: [4000, 4000],
  height: 7000,
  kind: 'deciduous',
});
const krzew = obiekt({
  id: 'krzew',
  type: 'shrub',
  pos: [24_000, 12_000],
  rot: 0,
  size: [1500, 1500],
  height: 1000,
});
const ogrodzenie = obiekt({
  id: 'plot',
  type: 'fence',
  points: [
    [2000, 18_000],
    [12_000, 18_000],
  ],
  height: 1500,
  gates: [],
});

/** Wszystkie kępki w prostokącie działki (komórki od 0 do końca) — do sprawdzeń globalnych. */
function wszystkie(r: RozmieszczenieTrawy): { x: number; y: number }[] {
  const wynik: { x: number; y: number }[] = [];
  for (let i = 0; i < 30_000 / KOMORKA; i++)
    for (let j = 0; j < 20_000 / KOMORKA; j++) {
      const k = r.kepka(i, j);
      if (k) wynik.push(k);
    }
  return wynik;
}

describe('rozmieszczenie trawy (E9-04)', () => {
  const obiekty: Obiekt[] = [dom, taras, drzewo, krzew, ogrodzenie];
  const r = new RozmieszczenieTrawy(DZIALKA, obiekty, KOMORKA);
  const kepki = wszystkie(r);

  it('jest deterministyczne: ta sama komórka daje tę samą kępkę, także w nowej instancji', () => {
    const inne = new RozmieszczenieTrawy(DZIALKA, obiekty, KOMORKA);
    expect(inne.kepka(10, 10)).toEqual(r.kepka(10, 10));
    expect(r.kepka(10, 10)).toBe(r.kepka(10, 10));
    expect(wszystkie(inne)).toEqual(kepki);
    // Kolejność komórek i promień nie wpływają na kępkę w komórce.
    const a = r.wPromieniu([15_000, 10_000], 5);
    const b = inne.wPromieniu([15_000, 10_000], 5);
    expect(b).toEqual(a);
  });

  it('kępki są w swoich komórkach, a ich liczba jest bliska gęstości 1 na komórkę', () => {
    for (const k of kepki.slice(0, 200)) {
      expect(k.x).toBeGreaterThan(0);
      expect(k.y).toBeGreaterThan(0);
    }
    const wolnaPowierzchnia = 30_000 * 20_000;
    const komorek = wolnaPowierzchnia / (KOMORKA * KOMORKA);
    expect(kepki.length).toBeGreaterThan(0.7 * komorek);
    expect(kepki.length).toBeLessThan(komorek);
    const k = r.kepka(5, 5);
    if (k) {
      expect(k.x).toBeGreaterThanOrEqual(5 * KOMORKA);
      expect(k.x).toBeLessThan(6 * KOMORKA);
      expect(k.wysokosc).toBeGreaterThan(0.6);
      expect(k.szerokosc).toBeGreaterThan(0.8);
      expect(k.obrot).toBeGreaterThanOrEqual(0);
      expect(k.obrot).toBeLessThan(2 * Math.PI);
    }
  });

  it('nigdzie poza działką ani przy brzegu (margines obrzeża)', () => {
    for (const k of kepki) {
      expect(polozeniePunktu([k.x, k.y], DZIALKA)).toBe('wewnatrz');
      expect(odlegloscOdBrzegu([k.x, k.y], DZIALKA)).toBeGreaterThanOrEqual(MARGINES_GRANICY);
    }
    // Komórki spoza działki są puste.
    expect(r.kepka(-10, 5)).toBeNull();
    expect(r.kepka(5, 1000)).toBeNull();
  });

  it('nigdzie w rzucie budynku, tarasu i krzewu; margines od obrysu', () => {
    const obrys = (o: Obiekt) => rzutObiektu(o as ObiektProstokatny);
    const poza = (o: Obiekt) =>
      kepki.every(
        (k) =>
          polozeniePunktu([k.x, k.y], obrys(o)) === 'na-zewnatrz' &&
          odlegloscOdBrzegu([k.x, k.y], obrys(o)) >= MARGINES_OBIEKTU - 1e-6,
      );
    expect(poza(dom)).toBe(true);
    expect(poza(taras)).toBe(true);
    expect(poza(krzew)).toBe(true);
    // Sąsiedztwo jest gęste: tuż obok domu kępki są (margines nie wycina pół działki).
    const przyDomu = kepki.filter(
      (k) => k.x > 8000 - 700 && k.x < 8000 && k.y > 6000 && k.y < 12_000,
    );
    expect(przyDomu.length).toBeGreaterThan(10);
  });

  it('drzewo: wykluczony tylko pień, pod koroną trawa rośnie', () => {
    const srodek: Punkt = [6000, 14_000];
    const wPniu = kepki.filter(
      (k) => Math.hypot(k.x - srodek[0], k.y - srodek[1]) < 200 + MARGINES_OBIEKTU,
    );
    expect(wPniu).toHaveLength(0);
    const podKorona = kepki.filter(
      (k) =>
        Math.hypot(k.x - srodek[0], k.y - srodek[1]) < 1900 &&
        Math.hypot(k.x - srodek[0], k.y - srodek[1]) > 600,
    );
    expect(podKorona.length).toBeGreaterThan(5);
  });

  it('ogrodzenie: pas MARGINES_LINII po obu stronach linii bez kępek', () => {
    for (const k of kepki) {
      if (k.x >= 2000 - MARGINES_LINII && k.x <= 12_000 + MARGINES_LINII) {
        expect(Math.abs(k.y - 18_000), `x=${k.x}`).toBeGreaterThan(MARGINES_LINII);
      }
    }
  });

  it('wPromieniu zwraca tylko kępki w promieniu i wszystkie takie kępki', () => {
    const srodek: Punkt = [15_000, 10_000];
    const w = r.wPromieniu(srodek, 6);
    expect(w.length).toBeGreaterThan(0);
    for (const k of w)
      expect(Math.hypot(k.x - srodek[0], k.y - srodek[1])).toBeLessThanOrEqual(6000);
    const oczekiwane = kepki.filter((k) => Math.hypot(k.x - srodek[0], k.y - srodek[1]) <= 6000);
    expect(w).toHaveLength(oczekiwane.length);
  });

  it('maksKepek jest górnym ograniczeniem liczby kępek w promieniu', () => {
    for (const [promien, komorka] of [
      [15, 0.55],
      [10, 0.7],
      [2, 0.5],
    ] as const) {
      const w = new RozmieszczenieTrawy(
        [
          [-50_000, -50_000],
          [50_000, -50_000],
          [50_000, 50_000],
          [-50_000, 50_000],
        ],
        [],
        Math.round(komorka * 1000),
      );
      expect(w.wPromieniu([0, 0], promien).length).toBeLessThanOrEqual(maksKepek(promien, komorka));
    }
  });

  it('działka L: kępki tylko w ramionach, nigdy we wcięciu', () => {
    const l: Punkt[] = [
      [0, 0],
      [20_000, 0],
      [20_000, 8000],
      [8000, 8000],
      [8000, 20_000],
      [0, 20_000],
    ];
    const rl = new RozmieszczenieTrawy(l, [], KOMORKA);
    const w = rl.wPromieniu([10_000, 10_000], 12);
    expect(w.length).toBeGreaterThan(100);
    for (const k of w) expect(polozeniePunktu([k.x, k.y], l)).toBe('wewnatrz');
  });
});

describe('rozmieszczenie trawy na wzorcu', () => {
  it('wydajnosc-spacer: żadna kępka w obrysie budynku, wiaty, tarasu, studni i szamba', () => {
    const w = wczytajTekst(readFileSync('tests/wzorcowe/wydajnosc-spacer.planer.json', 'utf8'));
    if (!w.ok) throw new Error(w.blad.komunikat);
    const { site, objects } = w.wartosc.projekt;
    const r = new RozmieszczenieTrawy(site.boundary as Punkt[], objects, KOMORKA);
    const k = r.wPromieniu([20_000, 30_000], 40);
    expect(k.length).toBeGreaterThan(1000);
    const ciezkie = objects.filter((o) =>
      [
        'house',
        'garage',
        'outbuilding',
        'carport',
        'gazebo',
        'terrace',
        'driveway',
        'parking',
      ].includes(o.type),
    );
    expect(ciezkie.length).toBeGreaterThanOrEqual(8);
    for (const o of ciezkie) {
      const obrys = rzutObiektu(o as ObiektProstokatny);
      for (const p of k) expect(polozeniePunktu([p.x, p.y], obrys), o.id).toBe('na-zewnatrz');
    }
  });
});

describe('geometria kępki', () => {
  it('sześć źdźbeł po jednym trójkącie, skończone współrzędne, kępka stoi na ziemi i ma ok. 0,3 m', () => {
    const s = siatkaKepki();
    expect(siatkaKepki()).toBe(s);
    expect(s.trojkaty).toBe(ZDZBLA_W_KEPCE);
    expect(s.pozycje).toHaveLength(s.trojkaty * 9);
    expect(s.kolory).toHaveLength(s.pozycje.length);
    expect(s.pozycje.every(Number.isFinite)).toBe(true);
    const ys = Array.from(
      { length: s.pozycje.length / 3 },
      (_, i) => s.pozycje[i * 3 + 1] as number,
    );
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeGreaterThan(0.2);
    expect(Math.max(...ys)).toBeLessThan(0.35);
    // Nasada ciemniejsza niż czubek (kolor liniowy, zielony kanał).
    const zielony = (i: number) => s.kolory[i * 3 + 1] as number;
    const dol = ys.findIndex((y) => y === 0);
    const gora = ys.indexOf(Math.max(...ys));
    expect(zielony(dol)).toBeLessThan(zielony(gora));
  });
});
