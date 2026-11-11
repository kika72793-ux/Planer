import { readdirSync, readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cosSin } from '@/geometria/wielokat';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import { punktMebla } from '@/projekt/meble';
import {
  BEZ_PRZEKSZTALCENIA,
  KLASYFIKACJA_POL,
  mapaBokowOdbicia,
  operacjaWstawUklad,
  przeksztalcGrupe,
  type Przeksztalcenie,
} from '@/projekt/przeksztalcenia';
import {
  AltanaSchemat,
  BramaSchemat,
  BudynekGospodarczySchemat,
  DachSchemat,
  DomSchemat,
  DrzwiSchemat,
  DrzewoSchemat,
  GarazSchemat,
  KondygnacjaSchemat,
  KrzewSchemat,
  MebelSchemat,
  MiejscePostojoweSchemat,
  ObiektSchemat,
  OgrodzenieSchemat,
  OknoDachoweSchemat,
  OtworSchemat,
  PodjazdSchemat,
  PomieszczenieSchemat,
  ProjektSchemat,
  ScianaDzialowaSchemat,
  ScianaSchemat,
  SchodySchemat,
  SzamboSchemat,
  StudniaSchemat,
  TarasSchemat,
  WiataSchemat,
  type Dom,
  type Obiekt,
  type Projekt,
  type Schody,
} from '@/projekt/schemat';
import { geometriaSchodow } from '@/wnetrza/schody';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { wczytajTekst } from '@/zapis/plik';

const KATALOG = new URL('../../wzorcowe/', import.meta.url).pathname;
const CZAS = new Date('2026-11-11T10:00:00.000Z');

function wzorzec(nazwa: string): Projekt {
  const w = wczytajTekst(readFileSync(`${KATALOG}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(`Wzorzec ${nazwa} nie wczytuje się`);
  return w.wartosc.projekt;
}

const WZORCE_Z_DOMAMI = readdirSync(KATALOG)
  .filter((p) => p.endsWith('.planer.json'))
  .map((p) => p.replace('.planer.json', ''))
  .filter((n) => wzorzec(n).objects.some((o) => o.type === 'house'));

const ODBICIE: Przeksztalcenie = { ...BEZ_PRZEKSZTALCENIA, odbicie: true };
const obrot = (k: number): Przeksztalcenie => ({ ...BEZ_PRZEKSZTALCENIA, obrot: k });
const dom = (o: readonly Obiekt[]): Dom => o.find((x) => x.type === 'house') as Dom;

describe('mapaBokowOdbicia', () => {
  it('prostokąt: S → S, E ↔ W, N → N', () => {
    const w = mapaBokowOdbicia(
      [
        [0, 0],
        [4000, 0],
        [4000, 3000],
        [0, 3000],
      ],
      4000,
    );
    expect(w.mapa).toEqual([0, 3, 2, 1]);
    expect(w.obrys).toEqual([
      [0, 0],
      [4000, 0],
      [4000, 3000],
      [0, 3000],
    ]);
  });

  it('„L”: obrys odbity, mapa boków wyliczona ręcznie', () => {
    const w = mapaBokowOdbicia(
      [
        [0, 0],
        [12000, 0],
        [12000, 6000],
        [7000, 6000],
        [7000, 10000],
        [0, 10000],
      ],
      12000,
    );
    expect(w.obrys).toEqual([
      [0, 0],
      [12000, 0],
      [12000, 10000],
      [5000, 10000],
      [5000, 6000],
      [0, 6000],
    ]);
    expect(w.mapa).toEqual([0, 5, 4, 3, 2, 1]);
  });

  it('własność: każdy bok odbity leży na boku wskazanym przez mapę (odwrócony kierunek)', () => {
    const wielokat = fc
      .tuple(
        fc.integer({ min: 3000, max: 20000 }),
        fc.integer({ min: 3000, max: 20000 }),
        fc.integer({ min: 1000, max: 2900 }),
        fc.integer({ min: 1000, max: 2900 }),
      )
      .map(([w, d, a, b]): [number, number][] => [
        [0, 0],
        [w, 0],
        [w, d - b],
        [w - a, d - b],
        [w - a, d],
        [0, d],
      ]);
    fc.assert(
      fc.property(wielokat, (o) => {
        const szer = o[1]?.[0] as number;
        const w = mapaBokowOdbicia(o, szer);
        o.forEach((p, k) => {
          const q = o[(k + 1) % o.length] as [number, number];
          const nowy = w.mapa[k] as number;
          expect(w.obrys[nowy]).toEqual([szer - q[0], q[1]]);
          expect(w.obrys[(nowy + 1) % o.length]).toEqual([szer - p[0], p[1]]);
        });
        expect(mapaBokowOdbicia(w.obrys, szer).obrys).toEqual(o);
      }),
    );
  });
});

describe('przeksztalcGrupe — wzorce z domami', () => {
  it.each(WZORCE_Z_DOMAMI)('%s: odbicie ×2 = wejście, obrót 4 × 9000 = wejście', (nazwa) => {
    const obiekty = wzorzec(nazwa).objects;
    expect(przeksztalcGrupe(przeksztalcGrupe(obiekty, ODBICIE), ODBICIE)).toEqual(obiekty);
    let o = obiekty;
    for (let i = 0; i < 4; i++) o = przeksztalcGrupe(o, obrot(9000));
    expect(o).toEqual(obiekty);
    // Odbicie i obrót dają obiekty zgodne ze schematem.
    for (const obiekt of [
      ...przeksztalcGrupe(obiekty, ODBICIE),
      ...przeksztalcGrupe(obiekty, { odbicie: true, obrot: 9000, przesuniecie: [1000, -2000] }),
    ]) {
      const w = ObiektSchemat.safeParse(obiekt);
      expect(w.success, `${obiekt.id}: ${w.error?.message}`).toBe(true);
    }
  });

  it('dom „L” odbity = ręczny rachunek (obrys, numery boków, `at`, `fall`)', () => {
    const odbity = dom(przeksztalcGrupe(wzorzec('dom-L-szesc-scian').objects, ODBICIE));
    expect(odbity.pos).toEqual([5000, 10000]);
    expect(odbity.rot).toBe(0);
    expect(odbity.size).toEqual([12000, 10000]);
    expect(odbity.outline).toEqual([
      [0, 0],
      [12000, 0],
      [12000, 10000],
      [5000, 10000],
      [5000, 6000],
      [0, 6000],
    ]);
    // Rachunek: bok k → mapa [0,5,4,3,2,1]; at' = długość boku − at − szerokość.
    expect(odbity.walls.map((s) => [s.side, s.openings[0]?.id, s.openings[0]?.at])).toEqual([
      [0, 'okno-1', 12000 - 1000 - 1200],
      [5, 'okno-2', 6000 - 1000 - 1200],
      [4, 'okno-3', 5000 - 1000 - 1200],
      [3, 'okno-4', 4000 - 1000 - 1200],
      [2, 'drzwi-1', 7000 - 1000 - 900],
      [1, 'okno-5', 10000 - 2000 - 1500],
    ]);
    expect(odbity.roof).toMatchObject({ type: 'shed', fall: 2 });
  });

  it('dom obrócony o 45° po dwóch odbiciach i obroty ćwiartkowe nie zmieniają rozmiaru', () => {
    const obiekty = wzorzec('dom-obrocony-45-stopni').objects;
    const o = przeksztalcGrupe(obiekty, ODBICIE);
    expect(dom(o).rot).toBe(36000 - 4500);
    expect(dom(o).size).toEqual(dom(obiekty).size);
  });
});

describe('przeksztalcGrupe — wnętrze domu', () => {
  const pietrowy = wzorzec('kosztorys-dom-pietrowy').objects;

  it('hinge: start ↔ end, swing i floor bez zmian; drzwi działowe: swing left ↔ right', () => {
    const przed = dom(pietrowy);
    const po = dom(przeksztalcGrupe(pietrowy, ODBICIE));
    const otwory = (d: Dom) => d.walls.flatMap((s) => s.openings);
    for (const o of otwory(przed)) {
      const p = otwory(po).find((x) => x.id === o.id);
      expect(p?.swing).toBe(o.swing);
      expect(p?.floor).toBe(o.floor);
      expect(p?.hinge).toBe(
        o.hinge === undefined ? undefined : o.hinge === 'start' ? 'end' : 'start',
      );
    }
  });

  it('meble: ta sama cecha mebla trafia w lustrzany obraz (punkt po punkcie), mirror przełączony', () => {
    const przed = dom(pietrowy);
    const po = dom(przeksztalcGrupe(pietrowy, ODBICIE));
    const W = przed.size[0];
    let sprawdzone = 0;
    przed.floors.forEach((f, i) => {
      f.furniture.forEach((m, j) => {
        const n = po.floors[i]?.furniture[j];
        if (!n) throw new Error('brak mebla');
        for (const [u, v] of [
          [0, 0],
          [m.size[0], 0],
          [m.size[0] / 4, m.size[1]],
          [m.size[0], m.size[1] / 3],
        ] as [number, number][]) {
          const [x, y] = punktMebla(m, [u, v]);
          const [x2, y2] = punktMebla(n, [u, v]);
          expect(Math.abs(x2 - (W - x))).toBeLessThanOrEqual(1);
          expect(Math.abs(y2 - y)).toBeLessThanOrEqual(1);
        }
        expect(n.mirror).toBe(m.mirror === true ? undefined : true);
        sprawdzone++;
      });
    });
    expect(sprawdzone).toBe(5);
  });

  const stopnie = (s: Schody, h: number) => geometriaSchodow(s, h).stopnie;
  const klucz = (p: readonly [number, number]) => `${p[0]},${p[1]}`;

  for (const rodzaj of ['straight', 'l', 'winder'] as const) {
    for (const turn of ['left', 'right'] as const) {
      for (const rot of [0, 9000, 4500, 27000]) {
        it(`schody ${rodzaj}/${turn}/rot ${rot}: rzut po odbiciu = odbity rzut ±1 mm, zakręt przeciwny`, () => {
          const bazowy = dom(pietrowy);
          const schody: Schody = {
            id: 'schody-1',
            pos: [1300, 2100],
            rot,
            kind: rodzaj,
            width: 900,
            risers: 16,
            going: 250,
            ...(rodzaj !== 'straight' && { turn, split: 7 }),
          };
          const f0 = bazowy.floors[0];
          if (!f0) throw new Error('brak kondygnacji');
          const wejscie: Dom = {
            ...bazowy,
            floors: [{ ...f0, stairs: [schody] }, ...bazowy.floors.slice(1)],
          };
          const po = dom(przeksztalcGrupe([wejscie], ODBICIE));
          const s2 = po.floors[0]?.stairs[0] as Schody;
          expect(s2.turn).toBe(
            rodzaj === 'straight' ? undefined : turn === 'left' ? 'right' : 'left',
          );
          const H = f0.height + f0.slab;
          const przed = stopnie(schody, H);
          const potem = stopnie(s2, H);
          expect(potem.length).toBe(przed.length);
          const W = wejscie.size[0];
          przed.forEach((st, i) => {
            const oczekiwane = st.wielokat.map(([x, y]): [number, number] => [W - x, y]);
            const rzeczywiste = potem[i]?.wielokat ?? [];
            expect(rzeczywiste.length).toBe(oczekiwane.length);
            // Ta sama figura: każdy wierzchołek odbity ma sąsiada w odległości ≤ 1 mm.
            for (const p of oczekiwane) {
              const najblizszy = Math.min(
                ...rzeczywiste.map((q) => Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]))),
              );
              expect(najblizszy, `stopień ${st.nr} wierzchołek ${klucz(p)}`).toBeLessThanOrEqual(1);
            }
          });
        });
      }
    }
  }
});

describe('przeksztalcGrupe — pokoje i ściany działowe (dom-pietrowy-pokoje-schody)', () => {
  const wejscie = wzorzec('dom-pietrowy-pokoje-schody');
  const pola = (obiekty: readonly Obiekt[]) => {
    const p = { ...wejscie, objects: [...obiekty] };
    const d = dom(obiekty);
    return d.floors.map((f) =>
      pomieszczeniaKondygnacji(p, d.id, f.id)
        .pomieszczenia.map((x) => ({ nazwa: x.nazwa, pole: x.poleMm2 }))
        .sort((a, b) => (a.nazwa ?? '').localeCompare(b.nazwa ?? '') || a.pole - b.pole),
    );
  };
  const bazowe = pola(wejscie.objects);

  it('baza ma pokoje', () => {
    expect(bazowe.flat().length).toBeGreaterThanOrEqual(6);
  });

  it.each([
    ['odbicie', ODBICIE],
    ['obrót 9000', obrot(9000)],
    ['obrót 18000', obrot(18000)],
    ['obrót 27000', obrot(27000)],
    ['odbicie + obrót 9000', { ...ODBICIE, obrot: 9000 }],
  ])('%s: pola pokoi identyczne co do mm²', (_nazwa, p) => {
    const po = przeksztalcGrupe(wejscie.objects, p as Przeksztalcenie);
    expect(pola(po)).toEqual(bazowe);
  });

  it.each([3000, 4500, 12345])(
    'obrót %i: ta sama liczba pokoi i nazwy, pola ±0,1 %, ściany działowe ≤ 1 mm od położenia dokładnego',
    (k) => {
      const przed = wejscie.objects;
      const po = przeksztalcGrupe(przed, obrot(k));
      const a = pola(po);
      expect(a.map((f) => f.map((x) => x.nazwa))).toEqual(bazowe.map((f) => f.map((x) => x.nazwa)));
      a.forEach((f, i) =>
        f.forEach((x, j) => {
          const b = bazowe[i]?.[j]?.pole as number;
          expect(Math.abs(x.pole - b) / b).toBeLessThanOrEqual(0.001);
        }),
      );
      // Położenie dokładne: obrót wokół środka obwiedni grupy (jak w module — obwiednia z narożników).
      const d = dom(przed);
      const [c, s] = cosSin(k);
      const cx = d.pos[0] + d.size[0] / 2;
      const cy = d.pos[1] + d.size[1] / 2;
      const dokladny = ([x, y]: readonly [number, number]): [number, number] => [
        cx + (x - cx) * c - (y - cy) * s,
        cy + (x - cx) * s + (y - cy) * c,
      ];
      const przedSciany = przed.filter((o) => o.type === 'partition');
      const poSciany = po.filter((o) => o.type === 'partition');
      przedSciany.forEach((o, i) => {
        const p = poSciany[i];
        if (o.type !== 'partition' || p?.type !== 'partition') throw new Error('typ');
        o.points.forEach((pt, j) => {
          const e = dokladny(pt);
          const r = p.points[j] as [number, number];
          // Środek obwiedni grupy = środek domu (ściany leżą w domu), z tolerancją zaokrągleń.
          expect(Math.abs(r[0] - e[0])).toBeLessThanOrEqual(1.5);
          expect(Math.abs(r[1] - e[1])).toBeLessThanOrEqual(1.5);
        });
      });
    },
  );
});

describe('przeksztalcGrupe — właściwości (fast-check)', () => {
  const liczba = (max: number) => fc.integer({ min: -max, max });
  const obiektLosowy = fc.oneof(
    fc
      .record({
        x: liczba(20000),
        y: liczba(20000),
        w: fc.integer({ min: 2000, max: 15000 }),
        d: fc.integer({ min: 2000, max: 15000 }),
        rot: fc.constantFrom(0, 9000, 18000, 27000),
        fall: fc.integer({ min: 0, max: 3 }),
        at: fc.integer({ min: 0, max: 800 }),
        side: fc.integer({ min: 0, max: 3 }),
      })
      .map(({ x, y, w, d, rot, fall, at, side }): Obiekt => ({
        id: 'dom-1',
        type: 'house',
        pos: [x, y],
        rot,
        size: [w, d],
        height: 3000,
        roof: { type: 'shed', fall, pitch: 1500, overhang: 0, windows: [] },
        walls: [
          {
            side,
            openings: [
              { id: 'o-1', kind: 'door', at, width: 900, floor: 'p', hinge: 'start', swing: 'in' },
            ],
          },
        ],
        wallThickness: 300,
        floors: [
          {
            id: 'p',
            name: 'Parter',
            kind: 'ground',
            height: 2600,
            slab: 300,
            rooms: [{ id: 'r-1', at: [Math.floor(w / 3), Math.floor(d / 3)] }],
            stairs: [
              {
                id: 's-1',
                pos: [500, 500],
                rot: 0,
                kind: 'l',
                width: 900,
                risers: 12,
                going: 250,
                turn: 'left',
                split: 5,
              },
            ],
            furniture: [],
          },
        ],
      })),
    fc
      .record({ x: liczba(20000), y: liczba(20000), r: fc.integer({ min: 300, max: 5000 }) })
      .map(({ x, y, r }): Obiekt => ({
        id: 'drzewo-1',
        type: 'tree',
        kind: 'deciduous',
        pos: [x, y],
        rot: 0,
        size: [r, r],
        height: 6000,
      })),
    fc
      .record({
        a: fc.tuple(liczba(20000), liczba(20000)),
        b: fc.tuple(liczba(20000), liczba(20000)),
      })
      .filter(({ a, b }) => a[0] !== b[0] || a[1] !== b[1])
      .map(({ a, b }): Obiekt => ({
        id: 'ogrodzenie-1',
        type: 'fence',
        points: [a, b],
        height: 1500,
        gates: [],
      })),
    fc
      .record({
        a: fc.tuple(liczba(20000), liczba(20000)),
        dx: fc.integer({ min: 1500, max: 9000 }),
      })
      .map(({ a, dx }): Obiekt => ({
        id: 'sciana-1',
        type: 'partition',
        points: [a, [a[0] + dx, a[1]]],
        thickness: 100,
        height: 2600,
        doors: [{ id: 'd-1', at: 300, width: 800, hinge: 'start', swing: 'left' }],
      })),
  );
  const grupa = fc
    .array(obiektLosowy, { minLength: 1, maxLength: 4 })
    .map((l) => l.map((o, i): Obiekt => ({ ...o, id: `${o.id.replace(/-\d+$/, '')}-${i + 1}` })));

  it('odbicie dwukrotne = identyczność', () => {
    fc.assert(
      fc.property(grupa, (g) => {
        expect(przeksztalcGrupe(przeksztalcGrupe(g, ODBICIE), ODBICIE)).toEqual(g);
      }),
    );
  });

  it('obrót 4 × 9000 (i 4 × 27000) = identyczność, także przy połówkowym środku obwiedni', () => {
    fc.assert(
      fc.property(grupa, fc.constantFrom(9000, 27000), (g, k) => {
        let o = g;
        for (let i = 0; i < 4; i++) o = przeksztalcGrupe(o, obrot(k));
        expect(o).toEqual(g);
      }),
    );
  });

  it('obrót 2 × 18000 = identyczność', () => {
    fc.assert(
      fc.property(grupa, (g) => {
        expect(przeksztalcGrupe(przeksztalcGrupe(g, obrot(18000)), obrot(18000))).toEqual(g);
      }),
    );
  });

  it('przesunięcie tam i z powrotem = identyczność', () => {
    fc.assert(
      fc.property(grupa, liczba(5000), liczba(5000), (g, dx, dy) => {
        const tam = przeksztalcGrupe(g, { ...BEZ_PRZEKSZTALCENIA, przesuniecie: [dx, dy] });
        expect(przeksztalcGrupe(tam, { ...BEZ_PRZEKSZTALCENIA, przesuniecie: [-dx, -dy] })).toEqual(
          g,
        );
      }),
    );
  });

  it('wszystkie współrzędne pozostają całkowite, a wynik przechodzi schemat', () => {
    fc.assert(
      fc.property(
        grupa,
        fc.boolean(),
        fc.integer({ min: 0, max: 35999 }),
        liczba(3000),
        (g, odbicie, k, d) => {
          // Wejście musi samo być poprawne (generator nie gwarantuje np. otworu w ścianie).
          fc.pre(g.every((x) => ObiektSchemat.safeParse(x).success));
          const o = przeksztalcGrupe(g, { odbicie, obrot: k, przesuniecie: [d, d] });
          for (const x of o) {
            expect(ObiektSchemat.safeParse(x).success, JSON.stringify(x)).toBe(true);
          }
        },
      ),
    );
  });

  it('bez przekształcenia — to samo (nowe obiekty)', () => {
    fc.assert(
      fc.property(grupa, (g) => {
        expect(przeksztalcGrupe(g, BEZ_PRZEKSZTALCENIA)).toEqual(g);
      }),
    );
  });
});

describe('kompletność pól schematu (przekształcenie nie pomija nowych pól)', () => {
  const rodzaje = [
    ['house', DomSchemat],
    ['garage', GarazSchemat],
    ['outbuilding', BudynekGospodarczySchemat],
    ['carport', WiataSchemat],
    ['gazebo', AltanaSchemat],
    ['terrace', TarasSchemat],
    ['driveway', PodjazdSchemat],
    ['parking', MiejscePostojoweSchemat],
    ['septic', SzamboSchemat],
    ['well', StudniaSchemat],
    ['tree', DrzewoSchemat],
    ['shrub', KrzewSchemat],
    ['fence', OgrodzenieSchemat],
    ['partition', ScianaDzialowaSchemat],
    ['gate', BramaSchemat],
    ['door', DrzwiSchemat],
    ['wall', ScianaSchemat],
    ['opening', OtworSchemat],
    ['roofWindow', OknoDachoweSchemat],
    ['floor', KondygnacjaSchemat],
    ['room', PomieszczenieSchemat],
    ['stairs', SchodySchemat],
    ['furniture', MebelSchemat],
  ] as const;

  it.each(rodzaje)('%s: każde pole schematu ma klasyfikację i odwrotnie', (nazwa, schemat) => {
    const pola = Object.keys((schemat as unknown as { shape: object }).shape).sort();
    expect(Object.keys(KLASYFIKACJA_POL[nazwa] ?? {}).sort()).toEqual(pola);
  });

  it('dach: każdy wariant ma klasyfikację pól', () => {
    for (const wariant of DachSchemat.options) {
      const typ = wariant.shape.type.value;
      expect(Object.keys(KLASYFIKACJA_POL[`roof:${typ}`] ?? {}).sort()).toEqual(
        Object.keys(wariant.shape).sort(),
      );
    }
    expect(DachSchemat.options.length).toBe(4);
  });

  it('obiekty: każdy rodzaj z ObiektSchemat jest w tabeli', () => {
    for (const wariant of ObiektSchemat.options) {
      expect(KLASYFIKACJA_POL[wariant.shape.type.value]).toBeDefined();
    }
  });

  it('pola „bez-zmian” faktycznie przechodzą bez zmiany w pełnym domu', () => {
    const wejscie = wzorzec('kosztorys-dom-pietrowy').objects;
    const przed = dom(wejscie);
    const po = dom(
      przeksztalcGrupe(wejscie, { odbicie: true, obrot: 9000, przesuniecie: [10, 20] }),
    );
    const sprawdz = (tabela: string, a: object, b: object) => {
      for (const [pole, klasa] of Object.entries(KLASYFIKACJA_POL[tabela] ?? {})) {
        if (klasa !== 'bez-zmian') continue;
        expect((b as Record<string, unknown>)[pole], `${tabela}.${pole}`).toEqual(
          (a as Record<string, unknown>)[pole],
        );
      }
    };
    sprawdz('house', przed, po);
    przed.floors.forEach((f, i) => {
      const g = po.floors[i];
      if (!g) throw new Error('kondygnacja');
      sprawdz('floor', f, g);
      f.rooms.forEach((r, j) => sprawdz('room', r, g.rooms[j] ?? {}));
      f.stairs.forEach((s, j) => sprawdz('stairs', s, g.stairs[j] ?? {}));
      f.furniture.forEach((m, j) => sprawdz('furniture', m, g.furniture[j] ?? {}));
    });
    przed.walls.forEach((s, i) => {
      const t = po.walls[i];
      expect(t?.openings.map((o) => o.id)).toEqual(s.openings.map((o) => o.id));
      s.openings.forEach((o, j) => sprawdz('opening', o, t?.openings[j] ?? {}));
    });
  });
});

describe('operacjaWstawUklad', () => {
  const zrodlo = wzorzec('kosztorys-dom-pietrowy');
  const uklad = zrodlo.objects.filter((o) => o.type === 'house' || o.type === 'partition');
  const bezDomu = (p: Projekt): Projekt => ({
    ...p,
    objects: p.objects.filter((o) => !uklad.some((u) => u.id === o.id)),
  });
  const wykonajOp = (p: Projekt, op: unknown) => {
    const w = wykonaj(nowaHistoria(p), op, CZAS);
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    return w.wartosc;
  };

  it('wstawienie do projektu bez domu: nowe id, jedna operacja, cofnięcie = stan sprzed', () => {
    const pusty = bezDomu(zrodlo);
    const w = operacjaWstawUklad(uklad, pusty.objects, {
      odbicie: true,
      obrot: 9000,
      przesuniecie: [500, 700],
    });
    if (!w) throw new Error('brak operacji');
    expect(w.usuwane).toBeNull();
    expect(w.ids).toHaveLength(uklad.length);
    const stan = wykonajOp(pusty, w.op);
    expect(ProjektSchemat.safeParse(stan.projekt).success).toBe(true);
    const id = stan.projekt.objects.map((o) => o.id);
    expect(new Set(id).size).toBe(id.length);
    expect(cofnij(stan).projekt).toEqual(pusty);
  });

  it('„Zastąp”: usuwa dom i jego ściany działowe (ręczne liczby), bez sierot, cofnij → toEqual', () => {
    const w = operacjaWstawUklad(uklad, zrodlo.objects, BEZ_PRZEKSZTALCENIA, 'dom-1');
    if (!w) throw new Error('brak operacji');
    // Ręcznie z pliku: dom + 6 ścian działowych; 10 otworów; 6 pokoi (3 z nazwą); 1 schody; 5 mebli.
    expect(w.usuwane).toEqual({
      ids: [
        'dom-1',
        'sciana-p-1',
        'sciana-p-2',
        'sciana-p-3',
        'sciana-g-1',
        'sciana-g-2',
        'sciana-g-3',
      ],
      otwory: 10,
      pokoje: 6,
      pokojeZNazwa: 3,
      schody: 1,
      meble: 5,
      scianyDzialowe: 6,
    });
    expect(w.op.type).toBe('batch');
    const stan = wykonajOp(zrodlo, w.op);
    const p = stan.projekt;
    expect(ProjektSchemat.safeParse(p).success).toBe(true);
    // Obiekty spoza układu zostają; układ wstawiony jeden raz.
    expect(p.objects.filter((o) => o.type === 'house')).toHaveLength(1);
    expect(p.objects.filter((o) => o.type === 'partition')).toHaveLength(6);
    expect(p.objects.some((o) => o.id === 'garaz-1')).toBe(true);
    expect(p.objects.some((o) => o.id === 'ogrodzenie-1')).toBe(true);
    // Bez sierot: każda ściana działowa z `floor` wskazuje kondygnację istniejącego domu.
    const kondygnacje = new Set(
      p.objects.flatMap((o) => (o.type === 'house' ? o.floors.map((f) => f.id) : [])),
    );
    for (const o of p.objects) {
      if (o.type === 'partition' && o.floor !== undefined)
        expect(kondygnacje.has(o.floor)).toBe(true);
    }
    const ids = p.objects.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(cofnij(stan).projekt).toEqual(zrodlo);
  });

  it('„Zastąp” w projekcie z dwoma domami usuwa tylko wskazany dom i jego ściany', () => {
    const drugi = operacjaWstawUklad(uklad, zrodlo.objects, {
      ...BEZ_PRZEKSZTALCENIA,
      przesuniecie: [30000, 0],
    });
    if (!drugi) throw new Error('brak operacji');
    const dwa = wykonajOp(zrodlo, drugi.op).projekt;
    expect(dwa.objects.filter((o) => o.type === 'house')).toHaveLength(2);
    const nowyDom = drugi.ids[0] as string;
    const w = operacjaWstawUklad(uklad, dwa.objects, BEZ_PRZEKSZTALCENIA, nowyDom);
    if (!w) throw new Error('brak operacji');
    expect(w.usuwane?.ids).toHaveLength(7);
    expect(w.usuwane?.ids).toContain(nowyDom);
    expect(w.usuwane?.ids).not.toContain('dom-1');
    const stan = wykonajOp(dwa, w.op).projekt;
    expect(ProjektSchemat.safeParse(stan).success).toBe(true);
    expect(stan.objects.filter((o) => o.type === 'house')).toHaveLength(2);
    expect(stan.objects.filter((o) => o.type === 'partition')).toHaveLength(12);
  });

  it('zastap nie wskazuje domu albo brak obiektów → null', () => {
    expect(operacjaWstawUklad(uklad, zrodlo.objects, BEZ_PRZEKSZTALCENIA, 'garaz-1')).toBeNull();
    expect(operacjaWstawUklad(uklad, zrodlo.objects, BEZ_PRZEKSZTALCENIA, 'nie-ma')).toBeNull();
    expect(operacjaWstawUklad([], zrodlo.objects, BEZ_PRZEKSZTALCENIA)).toBeNull();
  });

  it('przekształcenie nie zmienia wejścia (obiekty niezmienne)', () => {
    const kopia = structuredClone(uklad);
    operacjaWstawUklad(uklad, zrodlo.objects, { odbicie: true, obrot: 4500, przesuniecie: [1, 2] });
    expect(uklad).toEqual(kopia);
  });
});
