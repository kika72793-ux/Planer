import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny, parterDomu } from '@/projekt/domyslne';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import { obrysL } from '@/projekt/obrys';
import { zastosuj } from '@/projekt/operacje';
import { scianyDomu } from '@/projekt/sciany';
import { ProjektSchemat, type Dom, type Projekt } from '@/projekt/schemat';

const CZAS = new Date('2026-10-27T12:00:00.000Z');

function ok(projekt: Projekt, op: unknown): Projekt {
  const w = zastosuj(projekt, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc.projekt;
}

function dom(p: Projekt, id = 'dom-1'): Dom {
  const d = p.objects.find((o) => o.id === id);
  if (d?.type !== 'house') throw new Error(`brak domu ${id}`);
  return d;
}

const nowyDom: Dom = {
  id: 'garaz-1',
  type: 'house',
  pos: [0, 0],
  rot: 0,
  size: [3000, 6000],
  height: 2500,
  roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
  walls: [],
  wallThickness: 400,
  floors: [parterDomu('garaz-1', 2500)],
};

describe('zastosuj', () => {
  it('move: przesunięcie o 1 cm zmienia pozycję dokładnie o 10 mm', () => {
    const p = ok(projektDemo(), { type: 'move', id: 'dom-1', to: [5410, 12000] });
    expect(dom(p).pos).toEqual([5410, 12000]);
  });

  it('zapisuje operację w historii projektu z czasem', () => {
    const op = { type: 'rotate', id: 'dom-1', rot: 9000 };
    const p = ok(projektDemo(), op);
    expect(p.history).toEqual([{ op, time: '2026-10-27T12:00:00.000Z' }]);
    expect(dom(p).rot).toBe(9000);
  });

  it('nie zmienia projektu wejściowego', () => {
    const wejscie = projektDemo();
    const kopia = structuredClone(wejscie);
    ok(wejscie, { type: 'resize', id: 'dom-1', size: [12000, 9000] });
    expect(wejscie).toEqual(kopia);
  });

  it('resize, setHeight, setRoof', () => {
    let p = ok(projektDemo(), { type: 'resize', id: 'dom-1', size: [12000, 9000] });
    p = ok(p, { type: 'setHeight', id: 'dom-1', height: 6500 });
    p = ok(p, {
      type: 'setRoof',
      id: 'dom-1',
      roof: { type: 'hip', pitch: 3000, overhang: 700, windows: [] },
    });
    expect(dom(p)).toMatchObject({
      size: [12000, 9000],
      height: 6500,
      roof: { type: 'hip', pitch: 3000, overhang: 700, windows: [] },
    });
  });

  it('addObject i removeObject', () => {
    let p = ok(projektDemo(), { type: 'addObject', object: nowyDom });
    expect(p.objects.map((o) => o.id)).toEqual(['dom-1', 'garaz-1']);
    p = ok(p, { type: 'removeObject', id: 'dom-1' });
    expect(p.objects.map((o) => o.id)).toEqual(['garaz-1']);
  });

  it('setOpening dodaje otwór, tworzy brakującą ścianę i przenosi otwór o tym samym id', () => {
    const okno = {
      id: 'okno-1',
      kind: 'window',
      at: 1000,
      width: 1200,
      sill: 900,
      height: 1500,
      floor: 'dom-1-parter',
    };
    let p = ok(projektDemo(), { type: 'setOpening', objectId: 'dom-1', side: 0, opening: okno });
    expect(dom(p).walls.find((s) => s.side === 0)?.openings).toEqual([okno]);
    p = ok(p, {
      type: 'setOpening',
      objectId: 'dom-1',
      side: 1,
      opening: { ...okno, at: 2000 },
    });
    expect(dom(p).walls.find((s) => s.side === 0)?.openings).toEqual([]);
    expect(dom(p).walls.find((s) => s.side === 1)?.openings).toEqual([{ ...okno, at: 2000 }]);
  });

  it('removeOpening: po usunięciu ostatniego otworu ściana jest bez otworów', () => {
    const p = ok(projektDemo(), { type: 'removeOpening', objectId: 'dom-1', openingId: 'drzwi-1' });
    expect(dom(p).walls.find((s) => s.side === 2)?.openings).toEqual([]);
  });

  it('setVertex: zmiana boku z 20,80 na 21,00 m daje dokładnie 21000 mm', () => {
    let p = ok(projektDemo(), { type: 'setVertex', index: 1, point: [21000, 0] });
    p = ok(p, { type: 'setVertex', index: 2, point: [21000, 48100] });
    expect(p.site.boundary).toEqual([
      [0, 0],
      [21000, 0],
      [21000, 48100],
      [0, 48100],
    ]);
  });

  it('setBoundary: zawsze usuwa wskazanie drogi (boki nowej granicy nie odpowiadają starym)', () => {
    const trojkat = [
      [0, 0],
      [20000, 0],
      [0, 30000],
    ];
    const t = ok(projektDemo(), { type: 'setBoundary', boundary: trojkat });
    expect(t.site.boundary).toEqual(trojkat);
    expect(t.site.road).toBeUndefined();
    // Ta sama liczba boków, ale obrócona kolejność — droga 0 wskazywałaby inny bok.
    const obrocona = [
      [20800, 0],
      [20800, 48100],
      [0, 48100],
      [0, 0],
    ];
    expect(
      ok(projektDemo(), { type: 'setBoundary', boundary: obrocona }).site.road,
    ).toBeUndefined();
  });

  it('setRoad: wskazuje bok od drogi albo usuwa wskazanie', () => {
    expect(ok(projektDemo(), { type: 'setRoad', edge: 2 }).site.road).toEqual({ edge: 2 });
    expect(ok(projektDemo(), { type: 'setRoad', edge: null }).site.road).toBeUndefined();
    const bez = ok(projektDemo(), { type: 'setRoad', edge: null });
    expect(ok(bez, { type: 'setRoad', edge: 3 }).site.road).toEqual({ edge: 3 });
    const zly = zastosuj(projektDemo(), { type: 'setRoad', edge: 4 });
    expect(!zly.ok && zly.blad.kod).toBe('brak-wierzcholka');
  });

  describe('błędy — projekt pozostaje bez zmian', () => {
    it.each([
      [{ type: 'teleport', id: 'dom-1' }, 'niepoprawna-operacja'],
      [{ type: 'move', id: 'dom-1', to: [0.5, 0] }, 'niepoprawna-operacja'],
      [{ type: 'move', id: 'nie-ma', to: [0, 0] }, 'brak-obiektu'],
      [{ type: 'addObject', object: { ...nowyDom, id: 'dom-1' } }, 'obiekt-istnieje'],
      [{ type: 'removeOpening', objectId: 'dom-1', openingId: 'nie-ma' }, 'brak-otworu'],
      [{ type: 'removeOpening', objectId: 'nie-ma', openingId: 'drzwi-1' }, 'brak-obiektu'],
      [{ type: 'setVertex', index: 4, point: [0, 0] }, 'brak-wierzcholka'],
      // Zmniejszenie domu tak, że drzwi na ścianie N (4,00–5,00 m) wychodzą poza ścianę:
      [{ type: 'resize', id: 'dom-1', size: [4500, 10000] }, 'niepoprawny-wynik'],
      // Wierzchołek w miejscu sąsiedniego:
      [{ type: 'setVertex', index: 1, point: [0, 0] }, 'niepoprawny-wynik'],
      // „Klepsydra” — granica przecinająca się sama ze sobą (uwaga z recenzji):
      [{ type: 'setVertex', index: 2, point: [0, -10_000] }, 'niepoprawny-wynik'],
    ])('%j → %s', (op, kod) => {
      const wejscie = projektDemo();
      const w = zastosuj(wejscie, op, CZAS);
      expect(w.ok).toBe(false);
      if (!w.ok) {
        expect(w.blad.kod).toBe(kod);
        expect(w.blad.komunikaty.length).toBeGreaterThan(0);
      }
      expect(wejscie).toEqual(projektDemo());
    });
  });

  describe('kryterium E2-01: otwór poza ścianą lub nachodzący na inny jest odrzucany', () => {
    const okno = (at: number, width: number, id = 'okno-1') => ({
      id,
      kind: 'window',
      at,
      width,
      sill: 900,
      height: 1200,
      floor: 'dom-1-parter',
    });
    // Dom demo 10 × 10 m, wysokość 3 m, drzwi „drzwi-1” na ścianie 2 (N): 5,00–6,00 m od jej
    // początku (narożnik wschodni, ADR-020) — to samo miejsce co 4,00–5,00 m w schemacie 6.
    it.each([
      ['wychodzi poza ścianę 1 (E)', { side: 1, opening: okno(9500, 600) }, /poza ścianę 1 /],
      ['zaczyna się za końcem ściany', { side: 0, opening: okno(10_000, 100) }, /poza ścianę 0 /],
      ['nachodzi na drzwi', { side: 2, opening: okno(4900, 600) }, /nachodzą na siebie/],
      ['zawiera drzwi', { side: 2, opening: okno(3000, 3000) }, /nachodzą na siebie/],
      ['wyższy niż ściana', { side: 3, opening: { ...okno(0, 600), height: 2200 } }, /wyższy/],
    ])('setOpening: %s', (_, zmiana, komunikat) => {
      const wejscie = projektDemo();
      const w = zastosuj(wejscie, { type: 'setOpening', objectId: 'dom-1', ...zmiana }, CZAS);
      expect(w.ok).toBe(false);
      if (!w.ok) {
        expect(w.blad.kod).toBe('niepoprawny-wynik');
        expect(w.blad.komunikaty.join('; ')).toMatch(komunikat);
      }
      expect(wejscie).toEqual(projektDemo());
    });

    it('otwory stykające się i dosunięte do końca ściany są przyjmowane', () => {
      let p = ok(projektDemo(), {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 2,
        opening: okno(4000, 1000),
      });
      p = ok(p, {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 2,
        opening: okno(9000, 1000, 'okno-2'),
      });
      expect(dom(p).walls.find((s) => s.side === 2)?.openings).toHaveLength(3);
    });

    it('przeniesienie otworu na miejsce zajęte przez inny jest odrzucane', () => {
      const p = ok(projektDemo(), {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 0,
        opening: okno(0, 1000),
      });
      const w = zastosuj(
        p,
        { type: 'setOpening', objectId: 'dom-1', side: 2, opening: okno(4500, 1000) },
        CZAS,
      );
      expect(!w.ok && w.blad.kod).toBe('niepoprawny-wynik');
    });

    it.each([
      [
        // `at` liczone od narożnika wschodniego: drzwi kończą się 6,00 m od niego.
        'resize: ściana N krótsza niż koniec drzwi',
        { type: 'resize', id: 'dom-1', size: [5999, 10_000] },
      ],
      ['setHeight: ściana niższa niż drzwi', { type: 'setHeight', id: 'dom-1', height: 2000 }],
    ])('%s — odrzucone, projekt bez zmian', (_, op) => {
      const wejscie = projektDemo();
      const w = zastosuj(wejscie, op, CZAS);
      expect(!w.ok && w.blad.kod).toBe('niepoprawny-wynik');
      expect(wejscie).toEqual(projektDemo());
    });

    it('granice: ściana dokładnie do końca drzwi i dokładnie ich wysokości — przyjęte', () => {
      expect(
        dom(ok(projektDemo(), { type: 'resize', id: 'dom-1', size: [6000, 10_000] })).size,
      ).toEqual([6000, 10_000]);
      expect(dom(ok(projektDemo(), { type: 'setHeight', id: 'dom-1', height: 2100 })).height).toBe(
        2100,
      );
    });

    it('otwór na całą długość ściany jest przyjmowany', () => {
      const p = ok(projektDemo(), {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 1,
        opening: okno(0, 10_000),
      });
      expect(dom(p).walls.find((s) => s.side === 1)?.openings).toHaveLength(1);
    });
  });

  describe('E2-07: wymiary ręczne (addDimension / removeDimension)', () => {
    const wymiar = { id: 'wymiar-1', a: [5400, 12_000], b: [15_400, 12_000] };

    it('addDimension dodaje wymiar i zapisuje operację w historii', () => {
      const op = { type: 'addDimension', dimension: wymiar };
      const p = ok(projektDemo(), op);
      expect(p.dimensions).toEqual([wymiar]);
      expect(p.history).toEqual([{ op, time: '2026-10-27T12:00:00.000Z' }]);
      expect(ProjektSchemat.safeParse(p).success).toBe(true);
    });

    it('removeDimension usuwa tylko wskazany wymiar', () => {
      let p = ok(projektDemo(), { type: 'addDimension', dimension: wymiar });
      p = ok(p, { type: 'addDimension', dimension: { ...wymiar, id: 'wymiar-2', b: [5400, 0] } });
      p = ok(p, { type: 'removeDimension', id: 'wymiar-1' });
      expect(p.dimensions.map((w) => w.id)).toEqual(['wymiar-2']);
    });

    it('cofnięcie dodania wymiaru jest możliwe jedną operacją odwrotną (removeDimension)', () => {
      const p = ok(projektDemo(), { type: 'addDimension', dimension: wymiar });
      expect(ok(p, { type: 'removeDimension', id: 'wymiar-1' }).dimensions).toEqual([]);
    });

    it.each([
      ['powtórzone id', { type: 'addDimension', dimension: wymiar }, 'obiekt-istnieje'],
      [
        'a = b',
        { type: 'addDimension', dimension: { id: 'w-2', a: [1, 2], b: [1, 2] } },
        'niepoprawna-operacja',
      ],
      [
        'ułamek w mm',
        { type: 'addDimension', dimension: { id: 'w-2', a: [1.5, 2], b: [10, 2] } },
        'niepoprawna-operacja',
      ],
      ['brak wymiaru', { type: 'removeDimension', id: 'nie-ma' }, 'brak-obiektu'],
    ])('odrzuca: %s', (_opis, op, kod) => {
      const wejscie = ok(projektDemo(), { type: 'addDimension', dimension: wymiar });
      const kopia = structuredClone(wejscie);
      const w = zastosuj(wejscie, op, CZAS);
      expect(w.ok).toBe(false);
      if (!w.ok) {
        expect(w.blad.kod).toBe(kod);
        expect(w.blad.komunikaty.length).toBeGreaterThan(0);
      }
      expect(wejscie).toEqual(kopia);
    });

    it('schemat: dwa wymiary o tym samym id nie przechodzą walidacji projektu', () => {
      const p = projektDemo();
      p.dimensions = [wymiar, { ...wymiar, b: [0, 0] }] as typeof p.dimensions;
      expect(ProjektSchemat.safeParse(p).success).toBe(false);
    });
  });

  it('wynik każdej udanej operacji przechodzi walidację', () => {
    const p = ok(projektDemo(), { type: 'addObject', object: nowyDom });
    expect(ProjektSchemat.safeParse(p).success).toBe(true);
  });
});

describe('operacja zbiorcza batch (E2-09)', () => {
  const garaz = { ...nowyDom, id: 'garaz-2' };
  it('kilka operacji — jedna pozycja w historii; kolejne widzą wynik poprzednich', () => {
    const p = ok(projektDemo(), {
      type: 'batch',
      ops: [
        { type: 'addObject', object: garaz },
        { type: 'move', id: 'garaz-2', to: [1000, 1000] },
        { type: 'removeObject', id: 'dom-1' },
      ],
    });
    expect(p.objects.map((o) => o.id)).toEqual(['garaz-2']);
    expect(p.objects[0]).toMatchObject({ pos: [1000, 1000] });
    expect(p.history).toHaveLength(1);
    expect(p.history[0]?.op.type).toBe('batch');
  });

  it('błąd w środku — projekt bez zmian, komunikat wskazuje operację', () => {
    const wejscie = projektDemo();
    const w = zastosuj(
      wejscie,
      {
        type: 'batch',
        ops: [
          { type: 'addObject', object: garaz },
          { type: 'move', id: 'nie-ma', to: [0, 0] },
        ],
      },
      CZAS,
    );
    expect(!w.ok && w.blad).toEqual({
      kod: 'brak-obiektu',
      komunikaty: ['Operacja 2: Nie ma obiektu „nie-ma”'],
    });
    expect(wejscie).toEqual(projektDemo());
    // Wynik niepoprawny po całości (dwa obiekty o tym samym id) — też odrzucony.
    const dwa = zastosuj(
      wejscie,
      {
        type: 'batch',
        ops: [
          { type: 'addObject', object: garaz },
          { type: 'addObject', object: garaz },
        ],
      },
      CZAS,
    );
    expect(!dwa.ok && dwa.blad.kod).toBe('obiekt-istnieje');
  });

  it('pusta i zagnieżdżona — odrzucone przez schemat', () => {
    expect(zastosuj(projektDemo(), { type: 'batch', ops: [] }, CZAS).ok).toBe(false);
    const zagniezdzona = {
      type: 'batch',
      ops: [{ type: 'batch', ops: [{ type: 'removeObject', id: 'dom-1' }] }],
    };
    const w = zastosuj(projektDemo(), zagniezdzona, CZAS);
    expect(!w.ok && w.blad.kod).toBe('niepoprawna-operacja');
  });
});

describe('E2-11: setOutline — obrys wielokątny (ADR-020)', () => {
  const okno = (id: string, at: number, width = 1000) => ({
    id,
    kind: 'window' as const,
    at,
    width,
    height: 1200,
    sill: 900,
    floor: 'dom-1-parter',
  });
  const L = obrysL(12_000, 10_000, 5000, 4000);
  /** Prostokąt 12 × 10 m w (0, 0), dach płaski, otwory na każdej ścianie. */
  const prostokat = (
    walls: Dom['walls'] = [
      { side: 0, openings: [okno('okno-1', 1000)] },
      { side: 1, openings: [okno('okno-2', 1000)] },
      // Ściana 2 (N) biegnie od (12 000, 10 000) na zachód: okno-3 na x 6000…5000.
      { side: 2, openings: [okno('okno-3', 6000)] },
      { side: 3, openings: [{ ...okno('drzwi-1', 2000, 900), kind: 'door' as const, sill: 0 }] },
    ],
    roof: Dom['roof'] = { type: 'flat', pitch: 0, overhang: 0, windows: [] },
  ): Projekt => ({
    ...projektDemo(),
    objects: [{ ...dom(projektDemo()), pos: [0, 0], size: [12_000, 10_000], roof, walls }],
  });

  it('prostokąt → „L”: S zostaje 0, E w dolnej części → 1, N za wycięciem → 4 (at − a), W → 5', () => {
    const p = ok(prostokat(), { type: 'setOutline', id: 'dom-1', outline: L });
    expect(dom(p).outline).toEqual(L);
    expect(dom(p).size).toEqual([12_000, 10_000]);
    expect(dom(p).walls).toEqual([
      { side: 0, openings: [okno('okno-1', 1000)] },
      { side: 1, openings: [okno('okno-2', 1000)] },
      { side: 4, openings: [okno('okno-3', 1000)] },
      { side: 5, openings: [{ ...okno('drzwi-1', 2000, 900), kind: 'door', sill: 0 }] },
    ]);
    // Te same miejsca na działce przed i po zmianie.
    const konce = (q: Projekt) =>
      scianyDomu(dom(q))
        .flatMap((s) => s.otwory.map((o) => [o.otwor.id, o.od, o.do] as const))
        .sort((a, b) => a[0].localeCompare(b[0]));
    expect(konce(p)).toEqual(konce(prostokat()));
  });

  it('otwory w wycięciu → odrzucenie z listą; batch [removeOpening…, setOutline] — jedno cofnij', () => {
    const wejscie = prostokat([
      { side: 1, openings: [okno('okno-2', 1000), okno('okno-5', 8000)] },
      { side: 2, openings: [okno('okno-4', 1000), okno('okno-3', 6000)] },
    ]);
    const w = zastosuj(wejscie, { type: 'setOutline', id: 'dom-1', outline: L }, CZAS);
    expect(!w.ok && w.blad).toEqual({
      kod: 'niepoprawna-operacja',
      komunikaty: ['Otwory okno-5, okno-4 nie leżą na ścianach nowego obrysu'],
    });
    const jeden = zastosuj(
      prostokat([{ side: 2, openings: [okno('okno-4', 1000)] }]),
      { type: 'setOutline', id: 'dom-1', outline: L },
      CZAS,
    );
    expect(!jeden.ok && jeden.blad.komunikaty).toEqual([
      'Otwór okno-4 nie leży na ścianie nowego obrysu',
    ]);
    const batch = {
      type: 'batch',
      ops: [
        { type: 'removeOpening', objectId: 'dom-1', openingId: 'okno-5' },
        { type: 'removeOpening', objectId: 'dom-1', openingId: 'okno-4' },
        { type: 'setOutline', id: 'dom-1', outline: L },
      ],
    };
    let stan = nowaHistoria(wejscie);
    const po = wykonaj(stan, batch, CZAS);
    if (!po.ok) throw new Error(po.blad.komunikaty.join('; '));
    stan = po.wartosc;
    expect(dom(stan.projekt).walls).toEqual([
      { side: 1, openings: [okno('okno-2', 1000)] },
      { side: 4, openings: [okno('okno-3', 1000)] },
    ]);
    const cofniety = cofnij(stan);
    expect(cofniety.projekt.objects).toEqual(wejscie.objects);
    expect(ponow(cofniety).projekt.objects).toEqual(stan.projekt.objects);
  });

  it('„L” → prostokąt (null i wielokąt kanoniczny): otwory wracają na ściany 0–3, bez `outline`', () => {
    const zL = ok(prostokat(), { type: 'setOutline', id: 'dom-1', outline: L });
    for (const outline of [
      null,
      [
        [0, 0],
        [12_000, 0],
        [12_000, 10_000],
        [0, 10_000],
      ],
    ]) {
      const p = ok(zL, { type: 'setOutline', id: 'dom-1', outline });
      expect('outline' in dom(p)).toBe(false);
      expect(dom(p).walls).toEqual(prostokat().objects[0] && dom(prostokat()).walls);
    }
    // Otwór na ścianie wewnętrznej „L” (3) nie ma odpowiednika na prostokącie.
    const zWewnetrzna = ok(zL, {
      type: 'setOpening',
      objectId: 'dom-1',
      side: 3,
      opening: okno('okno-9', 1000),
    });
    const w = zastosuj(zWewnetrzna, { type: 'setOutline', id: 'dom-1', outline: null }, CZAS);
    expect(!w.ok && w.blad.komunikaty).toEqual(['Otwór okno-9 nie leży na ścianie nowego obrysu']);
  });

  it('zmiana wymiarów „L” (ta sama liczba boków): ściany po indeksie; otwór, który się nie mieści — odrzucony', () => {
    let zL = ok(prostokat([]), { type: 'setOutline', id: 'dom-1', outline: L });
    zL = ok(zL, {
      type: 'setOpening',
      objectId: 'dom-1',
      side: 2,
      opening: okno('okno-1', 3000, 1500),
    });
    zL = ok(zL, { type: 'setOpening', objectId: 'dom-1', side: 4, opening: okno('okno-2', 1000) });
    const szerszy = obrysL(14_000, 10_000, 5000, 4000);
    const p = ok(zL, { type: 'setOutline', id: 'dom-1', outline: szerszy });
    expect(dom(p).size).toEqual([14_000, 10_000]);
    expect(dom(p).walls).toEqual(dom(zL).walls);
    // Wycięcie węższe (4 m): ściana 2 ma 4000 mm, okno-1 kończy się na 4500 mm.
    const w = zastosuj(
      zL,
      { type: 'setOutline', id: 'dom-1', outline: obrysL(12_000, 10_000, 4000, 4000) },
      CZAS,
    );
    expect(!w.ok && w.blad.kod).toBe('niepoprawny-wynik');
    expect(!w.ok && w.blad.komunikaty.join('; ')).toMatch(/poza ścianę 2 \(długość 4000 mm\)/);
  });

  it('`fall` jednospadowego przechodzi na skrajny bok o tej samej normalnej', () => {
    const shed = (fall: number) => ({
      type: 'shed' as const,
      fall,
      pitch: 1000,
      overhang: 300,
      windows: [],
    });
    const naL = (fall: number) => {
      const p = ok(prostokat([], shed(fall)), { type: 'setOutline', id: 'dom-1', outline: L });
      const r = dom(p).roof;
      return r.type === 'shed' ? r.fall : null;
    };
    expect([0, 1, 2, 3].map(naL)).toEqual([0, 1, 4, 5]);
    const zL = ok(prostokat([], shed(2)), { type: 'setOutline', id: 'dom-1', outline: L });
    const zpowrotem = ok(zL, { type: 'setOutline', id: 'dom-1', outline: null });
    expect(dom(zpowrotem).roof).toMatchObject({ type: 'shed', fall: 2 });
  });

  it('dach dwuspadowy na „L” — odrzucony przez walidację; batch z dachem płaskim — przyjęty', () => {
    const w = zastosuj(projektDemo(), { type: 'setOutline', id: 'dom-1', outline: L }, CZAS);
    expect(!w.ok && w.blad.kod).toBe('niepoprawny-wynik');
    expect(!w.ok && w.blad.komunikaty.join('; ')).toMatch(/tylko dla obrysu prostokątnego/);
    const p = ok(projektDemo(), {
      type: 'batch',
      ops: [
        {
          type: 'setRoof',
          id: 'dom-1',
          roof: { type: 'flat', pitch: 0, overhang: 500, windows: [] },
        },
        { type: 'setOutline', id: 'dom-1', outline: obrysL(10_000, 10_000, 4000, 4000) },
      ],
    });
    // drzwi-1 (ściana 2, x 5000…4000) leżą na ścianie 4 „L” od (6000, 10 000): at 1000.
    expect(dom(p).walls).toEqual([
      {
        side: 4,
        openings: [
          {
            id: 'drzwi-1',
            kind: 'door',
            at: 1000,
            width: 1000,
            height: 2100,
            // Kondygnacja przenosi się z otworem (ADR-039).
            floor: 'dom-1-parter',
          },
        ],
      },
    ]);
  });

  it('nie-budynek, brak obiektu, obrys niepoprawny — odrzucone przed zmianą', () => {
    const zWiata = ok(projektDemo(), {
      type: 'addObject',
      object: obiektDomyslny('carport', 'wiata-1', [0, 30_000]),
    });
    const wiata = zastosuj(zWiata, { type: 'setOutline', id: 'wiata-1', outline: L }, CZAS);
    expect(!wiata.ok && wiata.blad).toEqual({
      kod: 'niepoprawna-operacja',
      komunikaty: ['Obiekt „wiata-1” (wiata) nie ma ścian — obrys mają tylko budynki'],
    });
    const brak = zastosuj(projektDemo(), { type: 'setOutline', id: 'nie-ma', outline: L }, CZAS);
    expect(!brak.ok && brak.blad.kod).toBe('brak-obiektu');
    const zgodnie = [...L].reverse();
    const cw = zastosuj(prostokat(), { type: 'setOutline', id: 'dom-1', outline: zgodnie }, CZAS);
    expect(!cw.ok && cw.blad).toEqual({
      kod: 'niepoprawna-operacja',
      komunikaty: [
        'Obrys budynku: wierzchołki muszą być w kolejności przeciwnej do ruchu wskazówek zegara (są zgodnie z nim)',
      ],
    });
    const ulamek = zastosuj(
      prostokat(),
      {
        type: 'setOutline',
        id: 'dom-1',
        outline: [
          [0, 0],
          [1000.5, 0],
          [0, 1000],
        ],
      },
      CZAS,
    );
    expect(!ulamek.ok && ulamek.blad.kod).toBe('niepoprawna-operacja');
  });

  it('resize budynku z obrysem — odrzucony z prośbą o zmianę wymiarów kształtu', () => {
    const zL = ok(prostokat(), { type: 'setOutline', id: 'dom-1', outline: L });
    const w = zastosuj(zL, { type: 'resize', id: 'dom-1', size: [13_000, 10_000] }, CZAS);
    expect(!w.ok && w.blad).toEqual({
      kod: 'niepoprawna-operacja',
      komunikaty: ['Obiekt „dom-1” (dom) ma obrys wielokątny — zmień wymiary kształtu'],
    });
    // Obrót i przesunięcie działają jak dla prostokąta.
    expect(dom(ok(zL, { type: 'rotate', id: 'dom-1', rot: 9000 })).outline).toEqual(L);
  });
});
