import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import {
  DomSchemat,
  OperacjaSchemat,
  opiszBledy,
  ProjektSchemat,
  type Dom,
  type Projekt,
  WERSJA_SCHEMATU,
} from '@/projekt/schemat';

function bledy(dane: unknown): string[] {
  const w = ProjektSchemat.safeParse(dane);
  return w.success ? [] : opiszBledy(w.error);
}

function zmien(f: (p: Projekt) => void): Projekt {
  const p = structuredClone(projektDemo());
  f(p);
  return p;
}

function dom(p: Projekt): Dom {
  const d = p.objects[0];
  if (d?.type !== 'house') throw new Error('brak domu w projekcie demo');
  return d;
}

describe('ProjektSchemat', () => {
  it('przyjmuje projekt demo ze specyfikacji', () => {
    expect(bledy(projektDemo())).toEqual([]);
  });

  it('odrzuca 20.8 zamiast 20800 i wskazuje ścieżkę pola', () => {
    const p = zmien((p) => {
      p.site.boundary[1] = [20.8, 0];
    });
    const b = bledy(p);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatch(/^site\.boundary\[1\]\[0\]: /);
  });

  it('odrzuca nieznane pola i złą wersję schematu lub jednostki', () => {
    expect(bledy({ ...projektDemo(), dodatkowe: 1 })).toHaveLength(1);
    expect(bledy({ ...projektDemo(), schemaVersion: WERSJA_SCHEMATU + 1 })[0]).toMatch(
      /^schemaVersion/,
    );
    expect(bledy({ ...projektDemo(), units: 'm' })[0]).toMatch(/^units/);
  });

  it('wymaga co najmniej 3 wierzchołków granicy, bez powtórzeń obok siebie', () => {
    expect(
      bledy(
        zmien((p) => {
          p.site.boundary = [
            [0, 0],
            [1000, 0],
          ];
        }),
      ),
    ).toHaveLength(1);
    expect(
      bledy(
        zmien((p) => {
          p.site.boundary.push([0, 0]);
        }),
      ),
    ).toEqual(['site.boundary[0]: Dwa kolejne wierzchołki granicy są w tym samym miejscu']);
  });

  it('granica nie może się przecinać ani mieć zerowego pola', () => {
    const klepsydra = zmien((p) => {
      p.site.boundary = [
        [0, 0],
        [20_800, 48_100],
        [20_800, 0],
        [0, 48_100],
      ];
    });
    expect(bledy(klepsydra)).toEqual([
      'site.boundary: Granica działki przecina się sama ze sobą albo ma zerowe pole',
    ]);
    const kolec = zmien((p) => {
      p.site.boundary = [
        [0, 0],
        [10_000, 0],
        [20_000, 0],
      ];
    });
    expect(bledy(kolec)).toHaveLength(1);
  });

  it('sprawdza bok drogi i dane z ULDK', () => {
    expect(
      bledy(
        zmien((p) => {
          p.site.road = { edge: 4 };
        }),
      ),
    ).toEqual(['site.road.edge: Działka ma 4 boków — nie ma boku 4']);
    expect(
      bledy(
        zmien((p) => {
          p.site.source = 'uldk';
        }),
      ),
    ).toEqual(['site.source: Działka z ULDK musi mieć parcelId i origin2180']);
    expect(
      bledy(
        zmien((p) => {
          p.site.source = 'uldk';
          p.site.parcelId = '141201_1.0001.4769';
          p.site.origin2180 = [482206910, 673473540];
        }),
      ),
    ).toEqual([]);
  });

  it('odrzuca powtórzone identyfikatory obiektów', () => {
    const p = zmien((p) => {
      p.objects.push(structuredClone(dom(p)));
    });
    expect(bledy(p)).toEqual(['objects[1].id: Powtórzony identyfikator obiektu „dom-1”']);
  });

  it('współrzędne lokalne w zakresie ±10 km (ADR-009), origin2180 bez tego limitu', () => {
    expect(bledy(zmien((p) => void (dom(p).pos = [10_000_001, 0])))[0]).toMatch(
      /^objects\[0\]\.pos\[0\]:/,
    );
    expect(bledy(zmien((p) => void (dom(p).pos = [-10_000_000, 0])))).toEqual([]);
    expect(bledy(zmien((p) => void (dom(p).size = [10_000_001, 10_000])))).not.toEqual([]);
    expect(
      bledy(
        zmien((p) => {
          p.site.source = 'uldk';
          p.site.parcelId = '141201_1.0001.4769';
          p.site.origin2180 = [673_473_540, 482_206_910];
        }),
      ),
    ).toEqual([]);
  });

  it('kąty: 0 ≤ rot < 360°, nachylenie dachu < 90°', () => {
    expect(bledy(zmien((p) => void (dom(p).rot = 36_000)))).toHaveLength(1);
    expect(bledy(zmien((p) => void (dom(p).rot = 35_999)))).toEqual([]);
    expect(bledy(zmien((p) => void (dom(p).roof.pitch = 9000)))).toHaveLength(1);
  });

  it('rozmiary muszą być dodatnie, okap nieujemny', () => {
    const naPolu = (b: string[], pole: string) => b.some((x) => x.startsWith(pole));
    expect(naPolu(bledy(zmien((p) => void (dom(p).size = [0, 1000]))), 'objects[0].size[0]:')).toBe(
      true,
    );
    expect(naPolu(bledy(zmien((p) => void (dom(p).height = -1))), 'objects[0].height:')).toBe(true);
    expect(bledy(zmien((p) => void (dom(p).roof.overhang = -1)))[0]).toMatch(
      /^objects\[0\]\.roof\.overhang:/,
    );
  });
});

describe('DomSchemat — ściany i otwory', () => {
  const baza = (): Dom => structuredClone(dom(projektDemo()));
  const blad = (d: Dom) => {
    const w = DomSchemat.safeParse(d);
    return w.success ? [] : opiszBledy(w.error);
  };

  it('otwór nie może wychodzić poza ścianę', () => {
    const d = baza();
    d.walls[1]?.openings.push({ id: 'okno-1', kind: 'window', at: 9500, width: 600 });
    expect(blad(d)).toEqual([
      'walls[1].openings[0].width: Otwór wychodzi poza ścianę E (długość 10000 mm)',
    ]);
  });

  it('otwór dosunięty do końca ściany jest poprawny', () => {
    const d = baza();
    d.walls[1]?.openings.push({ id: 'okno-1', kind: 'window', at: 9400, width: 600 });
    expect(blad(d)).toEqual([]);
  });

  it('otwory nie mogą na siebie nachodzić, mogą się stykać', () => {
    const d = baza();
    d.walls[0]?.openings.push({ id: 'okno-1', kind: 'window', at: 4900, width: 500 });
    expect(blad(d)).toEqual(['walls[0].openings[1].at: Otwory na ścianie nachodzą na siebie']);
    const s = baza();
    s.walls[0]?.openings.push({ id: 'okno-1', kind: 'window', at: 5000, width: 500 });
    expect(blad(s)).toEqual([]);
  });

  it('długość ściany zależy od strony: N/S = szerokość, E/W = głębokość', () => {
    const d = baza();
    d.size = [12000, 8000];
    d.walls[0]?.openings.push({ id: 'okno-1', kind: 'window', at: 11000, width: 1000 });
    expect(blad(d)).toEqual([]);
    d.walls[1]?.openings.push({ id: 'okno-2', kind: 'window', at: 7500, width: 600 });
    expect(blad(d)).toHaveLength(1);
  });

  it('ściana tylko raz, identyfikatory otworów unikalne w domu', () => {
    const d = baza();
    d.walls.push({ side: 'N', openings: [] });
    expect(blad(d)).toEqual(['walls[2].side: Ściana N występuje dwa razy']);
    const e = baza();
    e.walls[1]?.openings.push({ id: 'drzwi-1', kind: 'door', at: 0, width: 900 });
    expect(blad(e)).toEqual(['walls[1].openings[0].id: Powtórzony identyfikator otworu „drzwi-1”']);
  });

  it('otwór nie może być wyższy niż ściana', () => {
    const d = baza();
    d.walls[1]?.openings.push({
      id: 'okno-1',
      kind: 'window',
      at: 0,
      width: 1000,
      sill: 900,
      height: 2200,
    });
    expect(blad(d)).toEqual(['walls[1].openings[0].height: Otwór jest wyższy niż ściana']);
  });
});

describe('OperacjaSchemat', () => {
  it('przyjmuje poprawne operacje', () => {
    for (const op of [
      { type: 'move', id: 'dom-1', to: [4000, 4000] },
      { type: 'rotate', id: 'dom-1', rot: 9000 },
      { type: 'removeOpening', objectId: 'dom-1', openingId: 'drzwi-1' },
      { type: 'setVertex', index: 2, point: [0, 0] },
    ]) {
      expect(OperacjaSchemat.safeParse(op).success).toBe(true);
    }
  });

  it('odrzuca nieznane typy, ułamkowe mm i dodatkowe pola', () => {
    expect(OperacjaSchemat.safeParse({ type: 'teleport', id: 'dom-1' }).success).toBe(false);
    expect(OperacjaSchemat.safeParse({ type: 'move', id: 'dom-1', to: [0.5, 0] }).success).toBe(
      false,
    );
    expect(
      OperacjaSchemat.safeParse({ type: 'move', id: 'dom-1', to: [0, 0], extra: true }).success,
    ).toBe(false);
  });
});

describe('opiszBledy', () => {
  it('błąd bez ścieżki zwraca sam komunikat', () => {
    const w = ProjektSchemat.safeParse(null);
    expect(w.success).toBe(false);
    if (!w.success) expect(opiszBledy(w.error)[0]).not.toMatch(/^:/);
  });
});
