import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import {
  ATRYBUTY_TYPU,
  KATEGORIA,
  maPolozenie,
  NAZWA_TYPU,
  powierzchniaZabudowy,
  type ObiektTypu,
} from '@/projekt/obiekty';
import { zastosuj } from '@/projekt/operacje';
import { kawalkiScianyDzialowej, WYSOKOSC_DRZWI_WEWNETRZNYCH } from '@/projekt/scianyDzialowe';
import { noweIdObiektu } from '@/projekt/schowek';
import { ObiektSchemat, OperacjaSchemat, opiszBledy, type Projekt } from '@/projekt/schemat';
import { wymagaProcedury } from '@/reguly/procedury';

// E8-01: ściana działowa — schemat, wartości domyślne, operacje, kawałki (2D/3D/kolizje).

const sciana = (nad: Partial<ObiektTypu<'partition'>> = {}): ObiektTypu<'partition'> => ({
  ...obiektDomyslny('partition', 'sciana-1', [2000, 20_000]),
  ...nad,
});

function zastosujOk(projekt: Projekt, op: unknown): Projekt {
  const w = zastosuj(projekt, OperacjaSchemat.parse(op));
  if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
  return w.wartosc.projekt;
}

const zSciana = (s = sciana()) => zastosujOk(projektDemo(), { type: 'addObject', object: s });

describe('ściana działowa — schemat i wartości domyślne', () => {
  it('domyślna: łamana 4 m, grubość 120 mm, wysokość 2700 mm, bez drzwi; przechodzi schemat', () => {
    const s = obiektDomyslny('partition', 'sciana-1', [1000, 2000]);
    expect(s).toEqual({
      id: 'sciana-1',
      type: 'partition',
      points: [
        [1000, 2000],
        [5000, 2000],
      ],
      thickness: 120,
      height: 2700,
      doors: [],
    });
    expect(ObiektSchemat.safeParse(s).success).toBe(true);
    expect(maPolozenie(s)).toBe(false);
  });

  it('kategoria „wnetrze”, nazwa, atrybut grubości, przedrostek id „sciana”', () => {
    expect(KATEGORIA.partition).toBe('wnetrze');
    expect(NAZWA_TYPU.partition).toBe('ściana działowa');
    expect(ATRYBUTY_TYPU.partition).toEqual(['thickness']);
    expect(noweIdObiektu(new Set(['sciana-1']), 'partition')).toBe('sciana-2');
  });

  it('nie liczy się do zabudowy ani do procedur', () => {
    const p = zSciana();
    expect(powierzchniaZabudowy(p)).toBe(powierzchniaZabudowy(projektDemo()));
    expect(wymagaProcedury(sciana())).toBe(false);
  });

  it('odrzuca ułamki, zerową grubość, drzwi poza ścianą, przez załamanie i nakładające się', () => {
    const zle = (nad: Record<string, unknown>) => {
      const w = ObiektSchemat.safeParse({ ...sciana(), ...nad });
      return w.success ? [] : opiszBledy(w.error);
    };
    expect(zle({ thickness: 120.5 })).not.toEqual([]);
    expect(zle({ thickness: 0 })).not.toEqual([]);
    expect(zle({ height: 2700.5 })).not.toEqual([]);
    expect(zle({ doors: [{ id: 'd', at: 3500, width: 900 }] })[0]).toContain(
      'Drzwi wychodzą poza ścianę',
    );
    const lamana = {
      points: [
        [0, 0],
        [2000, 0],
        [2000, 2000],
      ],
    };
    expect(zle({ ...lamana, doors: [{ id: 'd', at: 1500, width: 900 }] })[0]).toContain(
      'załamanie ściany',
    );
    expect(
      zle({
        doors: [
          { id: 'a', at: 0, width: 900 },
          { id: 'b', at: 800, width: 900 },
        ],
      })[0],
    ).toContain('nachodzą na siebie');
    expect(
      zle({
        doors: [
          { id: 'a', at: 0, width: 900 },
          { id: 'a', at: 1000, width: 900 },
        ],
      })[0],
    ).toContain('Powtórzony identyfikator drzwi');
    expect(zle({ ...lamana, doors: [{ id: 'd', at: 2000, width: 900 }] })).toEqual([]);
  });
});

describe('ściana działowa — operacje', () => {
  it('setDoor dodaje i zastępuje, removeDoor usuwa; brak drzwi — czytelny błąd', () => {
    let p = zSciana();
    p = zastosujOk(p, {
      type: 'setDoor',
      objectId: 'sciana-1',
      door: { id: 'drzwi-1', at: 1000, width: 900 },
    });
    p = zastosujOk(p, {
      type: 'setDoor',
      objectId: 'sciana-1',
      door: { id: 'drzwi-1', at: 2000, width: 800 },
    });
    const s = p.objects.find((o) => o.id === 'sciana-1');
    expect(s?.type === 'partition' && s.doors).toEqual([{ id: 'drzwi-1', at: 2000, width: 800 }]);
    p = zastosujOk(p, { type: 'removeDoor', objectId: 'sciana-1', doorId: 'drzwi-1' });
    const w = zastosuj(p, { type: 'removeDoor', objectId: 'sciana-1', doorId: 'drzwi-1' });
    expect(!w.ok && w.blad.kod).toBe('brak-drzwi');
  });

  it('drzwi poza ścianą odrzuca walidacja wyniku; setDoor na ogrodzeniu — nie obsługuje', () => {
    const p = zSciana();
    const w = zastosuj(p, {
      type: 'setDoor',
      objectId: 'sciana-1',
      door: { id: 'd', at: 3500, width: 900 },
    });
    expect(!w.ok && w.blad.kod).toBe('niepoprawny-wynik');
    const zOgrodzeniem = zastosujOk(projektDemo(), {
      type: 'addObject',
      object: obiektDomyslny('fence', 'ogrodzenie-9', [1000, 1000]),
    });
    const w2 = zastosuj(zOgrodzeniem, {
      type: 'setDoor',
      objectId: 'ogrodzenie-9',
      door: { id: 'd', at: 0, width: 900 },
    });
    expect(!w2.ok && w2.blad.kod).toBe('niepoprawna-operacja');
  });

  it('setFencePath zmienia łamaną, setHeight wysokość, setAttributes grubość; move — odrzucone', () => {
    let p = zSciana();
    p = zastosujOk(p, {
      type: 'setFencePath',
      id: 'sciana-1',
      points: [
        [2000, 20_000],
        [6000, 20_000],
        [6000, 23_000],
      ],
    });
    p = zastosujOk(p, { type: 'setHeight', id: 'sciana-1', height: 2500 });
    p = zastosujOk(p, { type: 'setAttributes', id: 'sciana-1', attributes: { thickness: 100 } });
    expect(p.objects.find((o) => o.id === 'sciana-1')).toMatchObject({
      points: [
        [2000, 20_000],
        [6000, 20_000],
        [6000, 23_000],
      ],
      height: 2500,
      thickness: 100,
    });
    const w = zastosuj(p, { type: 'move', id: 'sciana-1', to: [0, 0] });
    expect(!w.ok && w.blad.kod).toBe('niepoprawna-operacja');
    const w2 = zastosuj(p, { type: 'setAttributes', id: 'sciana-1', attributes: { kind: 'dug' } });
    expect(!w2.ok && w2.blad.kod).toBe('niepoprawna-operacja');
  });
});

describe('kawałki ściany działowej', () => {
  it('prosta z drzwiami: dwa kawałki od terenu i nadproże 2100…2700 nad drzwiami', () => {
    const k = kawalkiScianyDzialowej(sciana({ doors: [{ id: 'd', at: 1000, width: 900 }] }));
    expect(k).toEqual([
      {
        od: [2000, 20_000],
        do: [3000, 20_000],
        z0: 0,
        z1: 2700,
        nadproze: false,
        szerokoscDrzwi: 0,
      },
      {
        od: [3000, 20_000],
        do: [3900, 20_000],
        z0: WYSOKOSC_DRZWI_WEWNETRZNYCH,
        z1: 2700,
        nadproze: true,
        szerokoscDrzwi: 900,
      },
      {
        od: [3900, 20_000],
        do: [6000, 20_000],
        z0: 0,
        z1: 2700,
        nadproze: false,
        szerokoscDrzwi: 0,
      },
    ]);
  });

  it('łamana: kawałki przedłużone o pół grubości w wewnętrznym wierzchołku', () => {
    const k = kawalkiScianyDzialowej(
      sciana({
        points: [
          [0, 0],
          [4000, 0],
          [4000, 3000],
        ],
      }),
    );
    expect(k.map((x) => [x.od, x.do])).toEqual([
      [
        [0, 0],
        [4060, 0],
      ],
      [
        [4000, -60],
        [4000, 3000],
      ],
    ]);
  });

  it('ściana niższa niż drzwi: nadproże puste (z0 = z1)', () => {
    const k = kawalkiScianyDzialowej(
      sciana({ height: 2000, doors: [{ id: 'd', at: 0, width: 900 }] }),
    );
    expect(k[0]).toMatchObject({ nadproze: true, z0: 2000, z1: 2000 });
  });
});
