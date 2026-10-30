import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { srodekObiektu, type ObiektTypu } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';
import {
  czyInstancjonowany,
  instancjeZieleni,
  pojemnoscInstancji,
  RODZAJE_INSTANCJI,
  siatkaJednostkowa,
} from '@/scena3d/instancje';
import { siatkaObiektu } from '@/scena3d/modele';
import { punktNaScene, mmNaScene } from '@/scena3d/uklad';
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

const TOLERANCJA_M = 5e-6; // 0,005 mm w metrach

/**
 * Dla każdego drzewa i krzewu z `obiekty`: wierzchołki instancji (siatka jednostkowa × skala +
 * przesunięcie) równają się wierzchołkom części `pien` / `korona` z `siatkaObiektu` jako
 * multizbiory (tolerancja 0,005 mm). Zwraca liczbę porównanych części.
 */
function porownajZSiatka(obiekty: readonly Obiekt[], srodek: [number, number]): number {
  const grupy = instancjeZieleni(obiekty, srodek);
  let sprawdzone = 0;
  for (const o of obiekty) {
    if (!czyInstancjonowany(o)) continue;
    const siatka = siatkaObiektu(o, srodek);
    const wzor = (nazwa: string) => {
      const c = siatka.czesci.find((x) => x.nazwa === nazwa);
      return c ? wierzcholki(siatka.pozycje, c.od, c.liczba) : [];
    };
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
          v.every((x, i) => Math.abs(x - (u[i] as number)) < TOLERANCJA_M),
        );
        expect(k, `${o.id} ${czesc}: brak wierzchołka ${u.join(', ')}`).toBeGreaterThanOrEqual(0);
        dostane.splice(k, 1);
      }
      sprawdzone++;
    }
  }
  return sprawdzone;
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
    expect(porownajZSiatka(w.wartosc.projekt.objects, [1000, 2000])).toBeGreaterThan(0);
  });
  it('rot nie zmienia skal instancji; drzewo = pień + korona, krzew = jedna instancja', () => {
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

const wczytajWzorzec = (nazwa: string): { objects: Obiekt[]; srodek: [number, number] } => {
  const w = wczytajTekst(readFileSync(`tests/wzorcowe/${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  const b = w.wartosc.projekt.site.boundary;
  const xs = b.map((p) => p[0]);
  const ys = b.map((p) => p[1]);
  return {
    objects: w.wartosc.projekt.objects,
    srodek: [
      Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
      Math.round((Math.min(...ys) + Math.max(...ys)) / 2),
    ],
  };
};

describe('instancje = siatkaObiektu (E3-05)', () => {
  it('wzorzec wydajnosc-spacer: 12 drzew i 7 krzewów zgodne z siatką obiektu', () => {
    const { objects, srodek } = wczytajWzorzec('wydajnosc-spacer');
    // 12 koron + 12 pni + 7 koron krzewów
    expect(porownajZSiatka(objects, srodek)).toBe(12 + 12 + 7);
  });

  const losoweDrzewo = fc.record({
    kind: fc.constantFrom('deciduous', 'conifer'),
    srednica: fc.integer({ min: 200, max: 30_000 }),
    height: fc.integer({ min: 3, max: 60_000 }),
    rot: fc.integer({ min: 0, max: 35_999 }),
    pos: fc.tuple(
      fc.integer({ min: -20_000, max: 20_000 }),
      fc.integer({ min: -20_000, max: 20_000 }),
    ),
  });
  const losowyKrzew = fc.record({
    srednica: fc.integer({ min: 200, max: 30_000 }),
    height: fc.integer({ min: 3, max: 10_000 }),
    rot: fc.integer({ min: 0, max: 35_999 }),
    pos: fc.tuple(
      fc.integer({ min: -20_000, max: 20_000 }),
      fc.integer({ min: -20_000, max: 20_000 }),
    ),
  });
  const losowySrodek = fc.tuple(
    fc.integer({ min: -20_000, max: 20_000 }),
    fc.integer({ min: -20_000, max: 20_000 }),
  );

  it('własność: losowe drzewa (ø 200…30 000, height 3…60 000, dowolny rot) = siatkaObiektu', () => {
    fc.assert(
      fc.property(
        fc.array(losoweDrzewo, { minLength: 1, maxLength: 3 }),
        losowySrodek,
        (lista, srodek) => {
          const obiekty = lista.map((d, i) =>
            drzewo({
              id: `d${i}`,
              kind: d.kind,
              size: [d.srednica, d.srednica],
              height: d.height,
              rot: d.rot,
              pos: d.pos,
            }),
          );
          expect(porownajZSiatka(obiekty, srodek)).toBe(obiekty.length * 2);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('własność: losowe krzewy = siatkaObiektu', () => {
    fc.assert(
      fc.property(
        fc.array(losowyKrzew, { minLength: 1, maxLength: 4 }),
        losowySrodek,
        (lista, srodek) => {
          const obiekty = lista.map((k, i) =>
            obiekt({
              id: `k${i}`,
              type: 'shrub',
              pos: k.pos,
              rot: k.rot,
              size: [k.srednica, k.srednica],
              height: k.height,
            }),
          );
          expect(porownajZSiatka(obiekty, srodek)).toBe(obiekty.length);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('własność: skale > 0 i skończone, położenie z punktNaScene, kolejność id = kolejność obiektów', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            losoweDrzewo.map((d) => ({ ...d, typ: 'tree' as const })),
            losowyKrzew.map((k) => ({ ...k, typ: 'shrub' as const, kind: 'deciduous' as const })),
          ),
          { maxLength: 8 },
        ),
        losowySrodek,
        (lista, srodek) => {
          const obiekty = lista.map((d, i) =>
            d.typ === 'tree'
              ? drzewo({
                  id: `o${i}`,
                  kind: d.kind,
                  size: [d.srednica, d.srednica],
                  height: d.height,
                  rot: d.rot,
                  pos: d.pos,
                })
              : obiekt({
                  id: `o${i}`,
                  type: 'shrub',
                  pos: d.pos,
                  rot: d.rot,
                  size: [d.srednica, d.srednica],
                  height: d.height,
                }),
          );
          const grupy = instancjeZieleni(obiekty, srodek);
          let wszystkich = 0;
          for (const g of grupy) {
            const numery = g.instancje.map((x) => Number(x.id.slice(1)));
            expect(numery).toEqual([...numery].sort((a, b) => a - b)); // kolejność projektu
            for (const x of g.instancje) {
              wszystkich++;
              for (const v of [...x.skala, ...x.przesuniecie])
                expect(Number.isFinite(v)).toBe(true);
              for (const v of x.skala) expect(v).toBeGreaterThan(0);
              const o = obiekty[Number(x.id.slice(1))] as ObiektTypu<'tree'>;
              const [px, , pz] = punktNaScene(srodekObiektu(o), srodek);
              expect(x.przesuniecie[0]).toBeCloseTo(px, 9);
              expect(x.przesuniecie[2]).toBeCloseTo(pz, 9);
            }
          }
          // drzewo = 2 instancje, krzew = 1
          expect(wszystkich).toBe(lista.reduce((n, d) => n + (d.typ === 'tree' ? 2 : 1), 0));
        },
      ),
      { numRuns: 60 },
    );
  });

  it('rot obraca środek wokół pos (przesunięcie), ale nie zmienia skal instancji', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 35_999 }), (rot) => {
        const a = instancjeZieleni([drzewo({ rot: 0 })], [0, 0]);
        const o = drzewo({ rot });
        const b = instancjeZieleni([o], [0, 0]);
        expect(b.map((g) => g.instancje.map((x) => x.skala))).toEqual(
          a.map((g) => g.instancje.map((x) => x.skala)),
        );
        const [sx, sy] = srodekObiektu(o as ObiektTypu<'tree'>);
        const [px, , pz] = punktNaScene([sx, sy], [0, 0]);
        for (const g of b) {
          for (const x of g.instancje) {
            expect(x.przesuniecie[0]).toBeCloseTo(px, 9);
            expect(x.przesuniecie[2]).toBeCloseTo(pz, 9);
          }
        }
      }),
    );
  });

  it('granica iglastego: height 2 → zwykły model, height 3 → instancje zgodne z siatką (z denkiem)', () => {
    for (const [height, instancjonowany] of [
      [1, false],
      [2, false],
      [3, true],
      [4, true],
    ] as const) {
      const o = drzewo({ kind: 'conifer', height });
      expect(czyInstancjonowany(o), `height ${height}`).toBe(instancjonowany);
      const ile = instancjeZieleni([o], [0, 0]).map((g) => g.instancje.length);
      expect(ile).toEqual(instancjonowany ? [1, 0, 1, 0] : [0, 0, 0, 0]);
      if (instancjonowany) expect(porownajZSiatka([o], [0, 0])).toBe(2);
    }
    // Liściaste o height 1 jest instancjonowane (korona z siatki jednostkowej).
    expect(czyInstancjonowany(drzewo({ height: 1 }))).toBe(true);
  });

  it('obiekty innych typów nie są instancjonowane i nie dają instancji', () => {
    const { objects } = wczytajWzorzec('wydajnosc-spacer');
    const inne = objects.filter((o) => o.type !== 'tree' && o.type !== 'shrub');
    expect(inne).toHaveLength(11);
    for (const o of inne) expect(czyInstancjonowany(o), o.id).toBe(false);
    expect(instancjeZieleni(inne, [0, 0]).every((g) => g.instancje.length === 0)).toBe(true);
  });

  it('liczby instancji na rodzaj: wydajnosc-spacer = oczekiwane, drzewo 2, krzew 1', () => {
    const { objects, srodek } = wczytajWzorzec('wydajnosc-spacer');
    const oczekiwane = (
      JSON.parse(readFileSync('tests/wzorcowe/wydajnosc-spacer.oczekiwane.json', 'utf8')) as {
        instancje: Record<string, number>;
      }
    ).instancje;
    const grupy = instancjeZieleni(objects, srodek);
    expect(Object.fromEntries(grupy.map((g) => [g.rodzaj, g.instancje.length]))).toEqual(
      oczekiwane,
    );
    const drzewa = objects.filter((o) => o.type === 'tree');
    const krzewy = objects.filter((o) => o.type === 'shrub');
    expect(drzewa).toHaveLength(12);
    expect(krzewy).toHaveLength(7);
    expect(grupy.reduce((n, g) => n + g.instancje.length, 0)).toBe(12 * 2 + 7);
    // Każde drzewo dokładnie raz w pniach i raz w koronie, krzew raz.
    const ids = (r: string) => grupy.find((g) => g.rodzaj === r)?.instancje.map((i) => i.id);
    expect(ids('pien')).toEqual(drzewa.map((d) => d.id));
    expect(ids('krzew')).toEqual(krzewy.map((d) => d.id));
    expect([...(ids('korona-lisciasta') ?? []), ...(ids('korona-iglasta') ?? [])].sort()).toEqual(
      drzewa.map((d) => d.id).sort(),
    );
  });

  it('skale to półosie z mmNaScene: drzewo liściaste ø 4000 h 8000', () => {
    const g = instancjeZieleni([drzewo()], [0, 0]);
    const pien = g[0]?.instancje[0];
    const korona = g[1]?.instancje[0];
    expect(pien?.skala[0]).toBe(pien?.skala[2]);
    expect(pien?.skala[1]).toBeGreaterThan(0);
    expect(korona?.skala[0]).toBe(mmNaScene(2000));
    expect(korona?.skala[2]).toBe(mmNaScene(2000));
    // środek rzutu: pos + size / 2 = (7000, 9000) → scena (7, ·, −9)
    expect(korona?.przesuniecie[0]).toBe(7);
    expect(korona?.przesuniecie[2]).toBe(-9);
  });
});

describe('siatki jednostkowe (E3-05)', () => {
  type W = [number, number, number];
  const trojkatyJednostkowe = (r: (typeof RODZAJE_INSTANCJI)[number]) => {
    const p = siatkaJednostkowa(r).pozycje;
    const t: [W, W, W][] = [];
    for (let i = 0; i < p.length; i += 9) {
      t.push([
        [p[i] as number, p[i + 1] as number, p[i + 2] as number],
        [p[i + 3] as number, p[i + 4] as number, p[i + 5] as number],
        [p[i + 6] as number, p[i + 7] as number, p[i + 8] as number],
      ]);
    }
    return t;
  };
  // Środek bryły w układzie sceny (x, h, −y): pień i stożek 0…1 → h = 0,5; elipsoidy −1…1 → 0.
  const SRODEK_BRYLY: Record<string, W> = {
    pien: [0, 0.5, 0],
    'korona-iglasta': [0, 0.5, 0],
    'korona-lisciasta': [0, 0, 0],
    krzew: [0, 0, 0],
  };
  it.each(RODZAJE_INSTANCJI)(
    '%s: ściany na zewnątrz (normalna · (środek trójkąta − środek bryły) > 0)',
    (r) => {
      const c = SRODEK_BRYLY[r] as W;
      for (const [a, b, d] of trojkatyJednostkowe(r)) {
        const u: W = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const v: W = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
        const n: W = [
          u[1] * v[2] - u[2] * v[1],
          u[2] * v[0] - u[0] * v[2],
          u[0] * v[1] - u[1] * v[0],
        ];
        const s: W = [
          (a[0] + b[0] + d[0]) / 3 - c[0],
          (a[1] + b[1] + d[1]) / 3 - c[1],
          (a[2] + b[2] + d[2]) / 3 - c[2],
        ];
        expect(n[0] * s[0] + n[1] * s[1] + n[2] * s[2]).toBeGreaterThan(0);
      }
    },
  );
  it('budżety trójkątów jak w ADR-023: drzewo ≤ 200, krzew ≤ 150; siatki w granicach 0…1 (pień/stożek) i −1…1', () => {
    const ile = (r: (typeof RODZAJE_INSTANCJI)[number]) => trojkatyJednostkowe(r).length;
    expect(ile('pien') + ile('korona-lisciasta')).toBeLessThanOrEqual(200);
    expect(ile('pien') + ile('korona-iglasta')).toBeLessThanOrEqual(200);
    expect(ile('krzew')).toBeLessThanOrEqual(150);
    for (const r of RODZAJE_INSTANCJI) {
      const p = siatkaJednostkowa(r).pozycje;
      expect(p.every((x) => Number.isFinite(x))).toBe(true);
      for (let i = 0; i < p.length; i += 3) {
        expect(Math.abs(p[i] as number)).toBeLessThanOrEqual(1 + 1e-6);
        expect(Math.abs(p[i + 2] as number)).toBeLessThanOrEqual(1 + 1e-6);
        const h = p[i + 1] as number;
        const dolna = r === 'pien' || r === 'korona-iglasta' ? 0 : -1;
        expect(h).toBeGreaterThanOrEqual(dolna - 1e-6);
        expect(h).toBeLessThanOrEqual(1 + 1e-6);
      }
    }
  });
});
