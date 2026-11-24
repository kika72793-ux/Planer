import { describe, expect, it } from 'vitest';
import { indeksPrzeszkod } from '@/geometria/kolizje';
import { obiektDomyslny, TYPY_OBIEKTOW } from '@/projekt/domyslne';
import { ukladDomu } from '@/projekt/sciany';
import { otworyPrzelotowe } from '@/scena3d/budynki';
import {
  WYSOKOSC_KREGU_KOPANEJ,
  WYSOKOSC_OBUDOWY_WIERCONEJ,
  WYSOKOSC_WLAZU,
} from '@/scena3d/instalacje';
import { obrysSamochodu } from '@/scena3d/samochod';
import { PROG_STOPNIA, PROMIEN_PIESZEGO, przeszkodySpaceru } from '@/scena3d/przeszkody';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { domZ, idz, obiekt, POLNOC, POLUDNIE, projektZ, WSCHOD, ZACHOD } from './pomocnicze-spacer';

const R = PROMIEN_PIESZEGO;
const drzwi = (at: number, width: number, nad: Record<string, unknown> = {}) => ({
  id: 'o1',
  kind: 'door',
  at,
  width,
  height: 2100,
  ...nad,
});
const okno = (at: number, width: number, nad: Record<string, unknown> = {}) => ({
  id: 'o2',
  kind: 'window',
  at,
  width,
  height: 1200,
  sill: 900,
  ...nad,
});
/** Ściana północna (bok 2, y = 22000) biegnie w stronę −x; otwór [at, at + width] to x od 15400. */
const polnocna = (otwor: unknown) => [{ side: 2, openings: [otwor] }];
const srodekX = (at: number, width: number) => 15400 - at - width / 2;

describe('przeszkody — ściany', () => {
  it('ściana bez otworu jest nieprzechodnia z obu stron', () => {
    const p = projektZ([domZ()]);
    const z_poludnia = idz(p, [10400, 8000], POLNOC, 8);
    expect(z_poludnia.pozycja[1]).toBeCloseTo(12000 - R, 3);
    const z_wnetrza = idz(p, [10400, 17000], POLNOC, 8);
    expect(z_wnetrza.pozycja[1]).toBeCloseTo(22000 - 400 - R, 3);
    // Wnętrze budynku jest wolne: z wnętrza można dojść do lica wewnętrznego.
    expect(idz(p, [10400, 17000], POLUDNIE, 8).pozycja[1]).toBeCloseTo(12000 + 400 + R, 3);
  });

  it.each([0, 100, -100])('drzwi 800 mm są przechodnie (podejście z przesunięciem %i)', (dx) => {
    const p = projektZ([domZ(polnocna(drzwi(5000, 800)))]);
    const x = srodekX(5000, 800) + dx;
    expect(idz(p, [x, 17000], POLNOC, 8).pozycja[1]).toBeGreaterThan(24000);
    expect(idz(p, [x, 25000], POLUDNIE, 8).pozycja[1]).toBeLessThan(18000);
  });

  it('garaż (ściana 250 mm) też przepuszcza przez drzwi 800 mm', () => {
    const g = obiekt({
      id: 'g1',
      type: 'garage',
      pos: [5400, 12000],
      rot: 0,
      size: [6000, 6000],
      height: 2600,
      roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
      walls: [{ side: 2, openings: [drzwi(2000, 800)] }],
    });
    const p = projektZ([g]);
    const x = 11400 - 2000 - 400;
    expect(idz(p, [x, 15000], POLNOC, 8).pozycja[1]).toBeGreaterThan(19000);
  });

  it('próg: szczelina 502 mm przechodzi, 498 mm nie', () => {
    const przechodzi = (szer: number) =>
      idz(projektZ([domZ(polnocna(drzwi(5000, szer)))]), [srodekX(5000, szer), 17000], POLNOC, 8)
        .pozycja[1] > 23000;
    expect(przechodzi(502)).toBe(true);
    expect(przechodzi(498)).toBe(false);
  });

  it('okno nigdy nie jest przejściem, także z parapetem 0', () => {
    for (const sill of [900, 0]) {
      const p = projektZ([domZ(polnocna(okno(5000, 1000, { sill })))]);
      const koniec = idz(p, [srodekX(5000, 1000), 17000], POLNOC, 8).pozycja[1];
      expect(koniec).toBeCloseTo(22000 - 400 - R, 3);
    }
  });

  it('drzwi z progiem wyższym niż 200 mm albo górą niżej niż 1750 mm są ścianą', () => {
    for (const nad of [{ sill: 201 }, { height: 1700 }]) {
      const p = projektZ([domZ(polnocna(drzwi(5000, 1000, nad)))]);
      expect(idz(p, [srodekX(5000, 1000), 17000], POLNOC, 8).pozycja[1]).toBeLessThan(22000);
    }
    // Próg dokładnie 200 mm przechodzi.
    const p = projektZ([domZ(polnocna(drzwi(5000, 1000, { sill: 200 })))]);
    expect(idz(p, [srodekX(5000, 1000), 17000], POLNOC, 8).pozycja[1]).toBeGreaterThan(24000);
  });

  it('drzwi w narożnym klinie to ściana pełna, a model 3D też ich nie ma', () => {
    const dom = domZ([{ side: 0, openings: [drzwi(0, 300)] }]);
    if (dom.type !== 'house') throw new Error('dom');
    expect(otworyPrzelotowe(dom)).toEqual([]);
    const p = projektZ([dom]);
    expect(idz(p, [5550, 8000], POLNOC, 8).pozycja[1]).toBeCloseTo(12000 - R, 3);
  });

  it('otwór z ościeżem ukośnym przy narożniku: szerokość to bi − ai', () => {
    // Drzwi 0–1000 od narożnika: wewnętrznie zaczynają się dopiero w 400 mm → 600 mm w świetle.
    const dom = domZ([{ side: 0, openings: [drzwi(0, 1000)] }]);
    if (dom.type !== 'house') throw new Error('dom');
    const [o] = otworyPrzelotowe(dom);
    expect(o?.bi).toBeCloseTo(1000);
    expect(o?.ai).toBeCloseTo(400);
    const p = projektZ([dom]);
    expect(idz(p, [5400 + 700, 8000], POLNOC, 8).pozycja[1]).toBeGreaterThan(14000);
  });

  it('wąskie skrzydło jest bryłą pełną bez otworów', () => {
    const waski = obiekt({
      id: 'w1',
      type: 'outbuilding',
      pos: [5000, 10000],
      rot: 0,
      size: [400, 5000],
      height: 2500,
      roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
      walls: [{ side: 0, openings: [drzwi(50, 300)] }],
    });
    if (waski.type !== 'outbuilding') throw new Error('typ');
    expect(otworyPrzelotowe(waski)).toEqual([]);
    const p = projektZ([waski]);
    expect(idz(p, [5200, 7000], POLNOC, 8).pozycja[1]).toBeCloseTo(10000 - R, 3);
    expect(idz(p, [7000, 12000], ZACHOD, 8).pozycja[0]).toBeCloseTo(5400 + R, 3);
  });

  it('budynek obrócony o 30° — drzwi przechodnie, ściana obok nie', () => {
    const dom = domZ([{ side: 0, openings: [drzwi(4000, 1000)] }], { rot: 3000 });
    const p = projektZ([dom], {
      boundary: [
        [-30000, -30000],
        [60000, -30000],
        [60000, 60000],
        [-30000, 60000],
      ],
    });
    const { naDzialke, obroc } = ukladDomu({ pos: [5400, 12000], rot: 3000 });
    const kat = Math.PI / 2 + Math.PI / 6;
    const przez = idz(p, naDzialke([4500, -3000]), kat, 8).pozycja;
    const [lx, ly] = obroc([przez[0] - 5400, przez[1] - 12000]).map((v) => v); // pomocniczo
    expect(Math.hypot(lx as number, ly as number)).toBeGreaterThan(0);
    // Wynik we współrzędnych lokalnych: odwrotny obrót.
    const c = Math.cos(-Math.PI / 6);
    const s = Math.sin(-Math.PI / 6);
    const dx = przez[0] - 5400;
    const dy = przez[1] - 12000;
    const lokalnyY = dx * s + dy * c;
    expect(lokalnyY).toBeGreaterThan(1500);
    const obok = idz(p, naDzialke([1500, -3000]), kat, 8).pozycja;
    expect((obok[0] - 5400) * s + (obok[1] - 12000) * c).toBeLessThan(0);
  });
});

describe('przeszkody — pozostałe obiekty', () => {
  const ogrodzenie = (gates: unknown[], height = 1500) =>
    obiekt({
      id: 'f1',
      type: 'fence',
      points: [
        [2000, 5000],
        [12000, 5000],
      ],
      height,
      gates,
    });

  it('przęsło i zamknięta brama nie przepuszczają, a koniec ogrodzenia tak', () => {
    const p = projektZ([ogrodzenie([{ id: 'b1', kind: 'gate', at: 3000, width: 4000 }])]);
    for (const x of [2500, 5000, 7000, 9000]) {
      expect(idz(p, [x, 2000], POLNOC, 8).pozycja[1]).toBeLessThan(5000 - 15 - R + 1);
    }
    expect(idz(p, [13000, 2000], POLNOC, 8).pozycja[1]).toBeGreaterThan(9000);
  });

  it('niskie ogrodzenie (≤ 200 mm) jest przechodnie, wyższe blokuje', () => {
    const niskie = projektZ([ogrodzenie([], 200)]);
    expect(idz(niskie, [5000, 2000], POLNOC, 8).pozycja[1]).toBeGreaterThan(9000);
    const wyzsze = projektZ([ogrodzenie([], 201)]);
    expect(idz(wyzsze, [5000, 2000], POLNOC, 8).pozycja[1]).toBeLessThan(5000);
  });

  it('furtka i brama bez miejsca na skrzydło też blokują', () => {
    const p = projektZ([ogrodzenie([{ id: 'b1', kind: 'wicket', at: 3000, width: 1000 }])]);
    expect(idz(p, [3500, 2000], POLNOC, 8).pozycja[1]).toBeLessThan(5000);
    const waska = projektZ([ogrodzenie([{ id: 'b1', kind: 'gate', at: 3000, width: 160 }])]);
    expect(idz(waska, [3080, 2000], POLNOC, 8).pozycja[1]).toBeLessThan(5000);
  });

  it('wiata: pod dachem wolno, słupy blokują, auto blokuje', () => {
    const wiata = (parking: boolean) =>
      obiekt({
        ...obiektDomyslny('carport', 'w1', [5000, 5000]),
        size: [6000, 6000],
        parking,
        height: 2500,
      });
    const bez = projektZ([wiata(false)]);
    // Środkiem między słupami (rozstaw ≤ 3000 → słup pośredni na x = 8000) — x = 6500.
    expect(idz(bez, [6500, 3000], POLNOC, 8).pozycja[1]).toBeGreaterThan(12000);
    // Prosto w słup narożny (x = 5060).
    expect(idz(bez, [5060, 3000], POLNOC, 8).pozycja[1]).toBeCloseTo(5000 - R, 0);
    const zAutem = projektZ([wiata(true)]);
    const wnetrze = idz(zAutem, [6000, 8000], WSCHOD, 3).pozycja;
    expect(wnetrze[0]).toBeCloseTo(8000 - 900 - R, 3);
    const auto = przeszkodySpaceru(zAutem).filter(
      (o) => o.rodzaj === 'wielokat' && o.punkty.length === 4,
    );
    expect(auto.length).toBeGreaterThan(4);
  });

  it('miejsce postojowe: auto jest przeszkodą, płyta nie; za małe miejsce — bez auta', () => {
    const duze = obiekt({ ...obiektDomyslny('parking', 'p1', [5000, 5000]), size: [5000, 3000] });
    const obrys = obrysSamochodu([5000, 3000]).map((q) => [q[0] + 5000, q[1] + 5000] as const);
    const p = projektZ([duze]);
    expect(przeszkodySpaceru(p).filter((o) => o.rodzaj === 'wielokat')).toHaveLength(1);
    expect(idz(p, [7500, 3000], POLNOC, 8).pozycja[1]).toBeCloseTo(
      (obrys[0] as readonly [number, number])[1] - R,
      3,
    );
    expect(idz(p, [5100, 3000], POLNOC, 8).pozycja[1]).toBeGreaterThan(9000);
    const male = projektZ([
      obiekt({ ...obiektDomyslny('parking', 'p2', [5000, 5000]), size: [2000, 3000] }),
    ]);
    expect(przeszkodySpaceru(male).filter((o) => o.rodzaj === 'wielokat')).toHaveLength(0);
  });

  it('drzewo: pień blokuje, korona i krzew nie', () => {
    const drzewo = obiektDomyslny('tree', 't1', [8000, 8000]);
    const p = projektZ([drzewo]);
    const [cx, cy] = [8000 + drzewo.size[0] / 2, 8000 + drzewo.size[1] / 2];
    const koniec = idz(p, [cx, cy - 6000], POLNOC, 8).pozycja;
    expect(Math.hypot(koniec[0] - cx, koniec[1] - cy)).toBeGreaterThan(R);
    expect(Math.hypot(koniec[0] - cx, koniec[1] - cy)).toBeLessThan(R + 400);
    // Korona (promień > 1 m) jest przechodnia — pieszy dochodzi pod samo drzewo.
    expect(cy - koniec[1]).toBeLessThan(drzewo.size[1] / 2);
    const krzew = projektZ([obiektDomyslny('shrub', 'k1', [8000, 8000])]);
    expect(idz(krzew, [8750, 5000], POLNOC, 8).pozycja[1]).toBeGreaterThan(12000);
  });

  it.each([
    [90, false],
    [200, false],
    [201, true],
  ])('taras o wierzchu %i mm: przeszkoda = %s', (elevation, blokuje) => {
    const taras = obiekt({
      ...obiektDomyslny('terrace', 'ta1', [8000, 8000]),
      size: [4000, 4000],
      elevation,
    });
    const koniec = idz(projektZ([taras]), [10000, 5000], POLNOC, 8).pozycja[1];
    if (blokuje) expect(koniec).toBeCloseTo(8000 - R, 3);
    else expect(koniec).toBeGreaterThan(12000);
  });

  it('studnia blokuje; szambo, podjazd i krzew nie', () => {
    const studnia = obiektDomyslny('well', 's1', [8000, 8000]);
    const sr = [8000 + studnia.size[0] / 2, 8000 + studnia.size[1] / 2] as const;
    const koniec = idz(projektZ([studnia]), [sr[0], sr[1] - 4000], POLNOC, 8).pozycja;
    expect(sr[1] - koniec[1]).toBeCloseTo(studnia.size[1] / 2 + R, 3);
    for (const typ of ['septic', 'driveway', 'shrub'] as const) {
      const o = obiektDomyslny(typ, 'n1', [8000, 8000]);
      expect(przeszkodySpaceru(projektZ([o])).filter((q) => q.rodzaj !== 'odcinek')).toEqual([]);
    }
  });

  it('próg 200 mm: studnia i obudowa wyższe, szambo niższe', () => {
    expect(WYSOKOSC_KREGU_KOPANEJ).toBeGreaterThan(PROG_STOPNIA);
    expect(WYSOKOSC_OBUDOWY_WIERCONEJ).toBeGreaterThan(PROG_STOPNIA);
    expect(WYSOKOSC_WLAZU).toBeLessThanOrEqual(PROG_STOPNIA);
  });

  it('każdy typ obiektu ma decyzję o kolizji; nieznany typ to błąd programisty', () => {
    for (const typ of TYPY_OBIEKTOW) {
      const o = obiektDomyslny(typ, 'x1', [3000, 3000]);
      expect(() => przeszkodySpaceru(projektZ([o]))).not.toThrow();
    }
    const zly = { id: 'z', type: 'ufo' } as unknown as Obiekt;
    expect(() => przeszkodySpaceru(projektZ([zly]))).toThrow(/Brak decyzji/);
  });
});

describe('przeszkody — granica działki', () => {
  const ucieczka = (p: Projekt, start: [number, number]) =>
    [POLNOC, POLUDNIE, WSCHOD, ZACHOD, 0.7, 2.3, -2.3, -0.7].map(
      (k) => idz(p, start, k, 40, true).tor,
    );

  it('z prostokątnej działki nie da się wyjść', () => {
    for (const tor of ucieczka(projektZ([]), [10000, 20000])) {
      for (const [x, y] of tor) {
        expect(x).toBeGreaterThanOrEqual(R - 1e-3);
        expect(x).toBeLessThanOrEqual(20800 - R + 1e-3);
        expect(y).toBeGreaterThanOrEqual(R - 1e-3);
        expect(y).toBeLessThanOrEqual(48100 - R + 1e-3);
      }
    }
  });

  it('granica wklęsła i o obiegu zgodnym z zegarem też trzyma', () => {
    // „L”, obieg zgodny z zegarem.
    const boundary = [
      [0, 0],
      [0, 20000],
      [10000, 20000],
      [10000, 10000],
      [20000, 10000],
      [20000, 0],
    ] as [number, number][];
    const p = projektZ([], { boundary, road: { edge: 0 } });
    const wewnatrz = (x: number, y: number) =>
      x >= R - 1e-3 &&
      y >= R - 1e-3 &&
      x <= 20000 - R + 1e-3 &&
      y <= 20000 - R + 1e-3 &&
      !(x > 10000 - R + 1e-3 && y > 10000 - R + 1e-3);
    for (const tor of ucieczka(p, [5000, 5000])) {
      for (const [x, y] of tor) expect(wewnatrz(x, y)).toBe(true);
    }
  });
});

describe('przeszkody — czystość', () => {
  it('nie zmienia projektu (zamrożony obiekt) i daje poprawny indeks', () => {
    const p = projektZ([domZ(polnocna(drzwi(5000, 800)))]);
    const zamroz = (o: unknown): void => {
      if (o && typeof o === 'object') {
        Object.freeze(o);
        Object.values(o).forEach(zamroz);
      }
    };
    zamroz(p);
    const lista = przeszkodySpaceru(p);
    expect(lista.length).toBeGreaterThan(4);
    expect(() => indeksPrzeszkod(lista)).not.toThrow();
  });
});
