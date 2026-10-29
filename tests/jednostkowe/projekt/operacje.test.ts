import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { zastosuj } from '@/projekt/operacje';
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
    const okno = { id: 'okno-1', kind: 'window', at: 1000, width: 1200, sill: 900, height: 1500 };
    let p = ok(projektDemo(), { type: 'setOpening', objectId: 'dom-1', side: 'S', opening: okno });
    expect(dom(p).walls.find((s) => s.side === 'S')?.openings).toEqual([okno]);
    p = ok(p, {
      type: 'setOpening',
      objectId: 'dom-1',
      side: 'E',
      opening: { ...okno, at: 2000 },
    });
    expect(dom(p).walls.find((s) => s.side === 'S')?.openings).toEqual([]);
    expect(dom(p).walls.find((s) => s.side === 'E')?.openings).toEqual([{ ...okno, at: 2000 }]);
  });

  it('removeOpening: po usunięciu ostatniego otworu ściana jest bez otworów', () => {
    const p = ok(projektDemo(), { type: 'removeOpening', objectId: 'dom-1', openingId: 'drzwi-1' });
    expect(dom(p).walls.find((s) => s.side === 'N')?.openings).toEqual([]);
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
    });
    // Dom demo 10 × 10 m, wysokość 3 m, drzwi „drzwi-1” na ścianie N: 4,00–5,00 m.
    it.each([
      ['wychodzi poza ścianę E', { side: 'E', opening: okno(9500, 600) }, /poza ścianę E/],
      ['zaczyna się za końcem ściany', { side: 'S', opening: okno(10_000, 100) }, /poza ścianę S/],
      ['nachodzi na drzwi', { side: 'N', opening: okno(4900, 600) }, /nachodzą na siebie/],
      ['zawiera drzwi', { side: 'N', opening: okno(3000, 3000) }, /nachodzą na siebie/],
      ['wyższy niż ściana', { side: 'W', opening: { ...okno(0, 600), height: 2200 } }, /wyższy/],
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
        side: 'N',
        opening: okno(5000, 1000),
      });
      p = ok(p, {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 'N',
        opening: okno(9000, 1000, 'okno-2'),
      });
      expect(dom(p).walls.find((s) => s.side === 'N')?.openings).toHaveLength(3);
    });

    it('przeniesienie otworu na miejsce zajęte przez inny jest odrzucane', () => {
      const p = ok(projektDemo(), {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 'S',
        opening: okno(0, 1000),
      });
      const w = zastosuj(
        p,
        { type: 'setOpening', objectId: 'dom-1', side: 'N', opening: okno(4500, 1000) },
        CZAS,
      );
      expect(!w.ok && w.blad.kod).toBe('niepoprawny-wynik');
    });

    it.each([
      [
        'resize: ściana N krótsza niż koniec drzwi',
        { type: 'resize', id: 'dom-1', size: [4999, 10_000] },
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
        dom(ok(projektDemo(), { type: 'resize', id: 'dom-1', size: [5000, 10_000] })).size,
      ).toEqual([5000, 10_000]);
      expect(dom(ok(projektDemo(), { type: 'setHeight', id: 'dom-1', height: 2100 })).height).toBe(
        2100,
      );
    });

    it('otwór na całą długość ściany jest przyjmowany', () => {
      const p = ok(projektDemo(), {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 'E',
        opening: okno(0, 10_000),
      });
      expect(dom(p).walls.find((s) => s.side === 'E')?.openings).toHaveLength(1);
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
