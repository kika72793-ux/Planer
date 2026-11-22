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

/** Parter domu demo (ADR-039). */
const P = 'dom-1-parter';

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

  it('odrzuca powtórzone identyfikatory obiektów (i kondygnacji kopii domu, ADR-039)', () => {
    const p = zmien((p) => {
      p.objects.push(structuredClone(dom(p)));
    });
    expect(bledy(p)).toEqual([
      'objects[1].id: Powtórzony identyfikator obiektu „dom-1”',
      'objects[1].floors[0].id: Powtórzony identyfikator kondygnacji „dom-1-parter”',
    ]);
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
    d.walls[1]?.openings.push({ id: 'okno-1', kind: 'window', at: 9500, width: 600, floor: P });
    expect(blad(d)).toEqual([
      'walls[1].openings[0].width: Otwór wychodzi poza ścianę 1 (długość 10000 mm)',
    ]);
  });

  it('otwór dosunięty do końca ściany jest poprawny', () => {
    const d = baza();
    d.walls[1]?.openings.push({ id: 'okno-1', kind: 'window', at: 9400, width: 600, floor: P });
    expect(blad(d)).toEqual([]);
  });

  it('otwory nie mogą na siebie nachodzić, mogą się stykać', () => {
    // Ściana 2 (N) demo: drzwi-1 na 5000–6000 od jej początku.
    const d = baza();
    d.walls[0]?.openings.push({ id: 'okno-1', kind: 'window', at: 5900, width: 500, floor: P });
    expect(blad(d)).toEqual(['walls[0].openings[1].at: Otwory na ścianie nachodzą na siebie']);
    const s = baza();
    s.walls[0]?.openings.push({ id: 'okno-1', kind: 'window', at: 6000, width: 500, floor: P });
    expect(blad(s)).toEqual([]);
  });

  it('długość ściany zależy od boku: 0/2 (S/N) = szerokość, 1/3 (E/W) = głębokość', () => {
    const d = baza();
    d.size = [12000, 8000];
    d.walls[0]?.openings.push({ id: 'okno-1', kind: 'window', at: 11000, width: 1000, floor: P });
    expect(blad(d)).toEqual([]);
    d.walls[1]?.openings.push({ id: 'okno-2', kind: 'window', at: 7500, width: 600, floor: P });
    expect(blad(d)).toHaveLength(1);
  });

  it('ściana tylko raz, identyfikatory otworów unikalne w domu', () => {
    const d = baza();
    d.walls.push({ side: 2, openings: [] });
    expect(blad(d)).toEqual(['walls[2].side: Ściana 2 występuje dwa razy']);
    const e = baza();
    e.walls[1]?.openings.push({ id: 'drzwi-1', kind: 'door', at: 0, width: 900, floor: P });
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
      floor: P,
    });
    expect(blad(d)).toEqual(['walls[1].openings[0].height: Otwór jest wyższy niż ściana']);
  });
});

describe('DomSchemat — obrys wielokątny (E2-11, ADR-020)', () => {
  const L: [number, number][] = [
    [0, 0],
    [12_000, 0],
    [12_000, 6000],
    [7000, 6000],
    [7000, 10_000],
    [0, 10_000],
  ];
  const plaski = { type: 'flat' as const, pitch: 0, overhang: 0, windows: [] };
  const domL = (zmiany: Partial<Dom> = {}): Dom => ({
    ...structuredClone(dom(projektDemo())),
    size: [12_000, 10_000],
    outline: L,
    roof: plaski,
    walls: [],
    ...zmiany,
  });
  const blad = (d: Dom) => {
    const w = DomSchemat.safeParse(d);
    return w.success ? [] : opiszBledy(w.error);
  };

  it('„L” z otworem na każdej ścianie i dachem jednospadowym jest poprawny', () => {
    const d = domL({
      roof: { type: 'shed', fall: 4, pitch: 1000, overhang: 500, windows: [] },
      walls: [0, 1, 2, 3, 4, 5].map((side) => ({
        side,
        openings: [
          { id: `okno-${side}`, kind: 'window' as const, at: 1000, width: 1000, floor: P },
        ],
      })),
    });
    expect(blad(d)).toEqual([]);
    expect(bledy({ ...projektDemo(), objects: [d] })).toEqual([]);
  });

  it.each([
    [
      '2 wierzchołki',
      [
        [0, 0],
        [1000, 0],
      ],
      /outline: .*(3|elementów)/,
    ],
    ['65 wierzchołków', Array.from({ length: 65 }, (_, i) => [i, i % 2]), /outline: /],
    [
      'ułamek',
      [
        [0, 0],
        [12_000, 0],
        [12_000, 10_000.5],
        [0, 10_000],
      ],
      /outline\[2\]\[1\]/,
    ],
    [
      'ujemna współrzędna',
      [
        [-1, 0],
        [12_000, 0],
        [12_000, 10_000],
        [0, 10_000],
      ],
      /outline\[0\]\[0\]/,
    ],
  ] as const)('obrys: %s — odrzucony przez schemat', (_, outline, komunikat) => {
    const b = blad(domL({ outline: outline as unknown as [number, number][] }));
    expect(b.length).toBeGreaterThan(0);
    expect(b.join('; ')).toMatch(komunikat);
  });

  it.each([
    [
      'zerowy bok ostatni–pierwszy',
      [
        [0, 0],
        [12_000, 0],
        [12_000, 10_000],
        [0, 10_000],
        [0, 0],
      ],
      'outline: Obrys budynku: wierzchołki 4 i 0 są w tym samym miejscu',
    ],
    [
      'boki współliniowe',
      [
        [0, 0],
        [6000, 0],
        [12_000, 0],
        [12_000, 10_000],
        [0, 10_000],
      ],
      'outline: Obrys budynku: boki 0 i 1 leżą na jednej prostej',
    ],
    [
      'samoprzecięcie',
      [
        [0, 0],
        [12_000, 10_000],
        [12_000, 0],
        [0, 10_000],
      ],
      'outline: Obrys budynku przecina się sam ze sobą',
    ],
    [
      'obieg zgodny z zegarem',
      [...L].reverse(),
      'outline: Obrys budynku: wierzchołki muszą być w kolejności przeciwnej do ruchu wskazówek zegara (są zgodnie z nim)',
    ],
    [
      'min ≠ 0',
      [
        [1000, 0],
        [12_000, 0],
        [12_000, 10_000],
        [1000, 10_000],
      ],
      'outline: Obrys budynku: najmniejsze x i y wierzchołków muszą być równe 0',
    ],
  ] as const)('obrys: %s — błąd na polu outline', (_, outline, komunikat) => {
    expect(blad(domL({ outline: outline as unknown as [number, number][] }))).toEqual([komunikat]);
  });

  it('size różne od obwiedni obrysu — błąd', () => {
    expect(blad(domL({ size: [12_000, 11_000] }))).toEqual([
      'outline: Rozmiar budynku musi być obwiednią obrysu: 12000 × 10000 mm (jest 12000 × 11000 mm)',
    ]);
  });

  it('ściana spoza obrysu (side ≥ n), powtórzona ściana', () => {
    expect(blad(domL({ walls: [{ side: 6, openings: [] }] }))).toEqual([
      'walls[0].side: Nie ma ściany 6 (liczba ścian budynku: 6)',
    ]);
    // Prostokąt ma tylko 4 ściany.
    const p = structuredClone(dom(projektDemo()));
    p.walls.push({ side: 4, openings: [] });
    expect(blad(p)).toEqual(['walls[2].side: Nie ma ściany 4 (liczba ścian budynku: 4)']);
    expect(
      blad(
        domL({
          walls: [
            { side: 5, openings: [] },
            { side: 5, openings: [] },
          ],
        }),
      ),
    ).toEqual(['walls[1].side: Ściana 5 występuje dwa razy']);
    expect(blad(domL({ walls: [{ side: 64, openings: [] }] }))[0]).toMatch(/^walls\[0\]\.side:/);
  });

  it('dach dwuspadowy i czterospadowy na „L” — odrzucony; spadek na ścianę 2 „L” (wewnętrzną) — też', () => {
    for (const roof of [
      { type: 'gable' as const, ridge: 'x' as const, pitch: 3500, overhang: 0, windows: [] },
      { type: 'hip' as const, pitch: 3500, overhang: 0, windows: [] },
    ]) {
      expect(blad(domL({ roof }))).toEqual([
        'roof.type: Dach dwuspadowy i czterospadowy — tylko dla obrysu prostokątnego; wybierz płaski albo jednospadowy',
      ]);
    }
    expect(
      blad(domL({ roof: { type: 'shed', fall: 2, pitch: 1000, overhang: 0, windows: [] } })),
    ).toEqual(['roof.fall: Dach jednospadowy musi opadać w stronę ściany zewnętrznej']);
  });

  it('okno dachowe w wycięciu „L” — poza dachem; okap za duży dla wąskiego wcięcia „U”', () => {
    expect(
      blad(
        domL({
          roof: { ...plaski, windows: [{ id: 'sw-1', pos: [8000, 7000], size: [1000, 1000] }] },
        }),
      ),
    ).toEqual(['roof.windows[0]: Okno dachowe „sw-1” wychodzi poza dach']);
    const U: [number, number][] = [
      [0, 0],
      [12_000, 0],
      [12_000, 8000],
      [8000, 8000],
      [8000, 4000],
      [4000, 4000],
      [4000, 8000],
      [0, 8000],
    ];
    expect(
      blad(domL({ outline: U, size: [12_000, 8000], roof: { ...plaski, overhang: 2001 } })),
    ).toEqual(['roof.overhang: Okap za duży dla kształtu budynku']);
    expect(
      blad(domL({ outline: U, size: [12_000, 8000], roof: { ...plaski, overhang: 1999 } })),
    ).toEqual([]);
  });

  it('otwór na ścianie ukośnej: długość rzeczywista, porównanie z tolerancją obliczeń', () => {
    // Trójkąt 3-4-5 (ściana 1 = 5000 mm) i trójkąt 3 × 3 m (ściana 1 ≈ 4242,64 mm).
    const trojkat = (
      outline: [number, number][],
      size: [number, number],
      at: number,
      width: number,
    ) =>
      blad(
        domL({
          outline,
          size,
          walls: [{ side: 1, openings: [{ id: 'o', kind: 'window', at, width, floor: P }] }],
        }),
      );
    const t345: [number, number][] = [
      [0, 0],
      [4000, 0],
      [0, 3000],
    ];
    expect(trojkat(t345, [4000, 3000], 0, 5000)).toEqual([]);
    expect(trojkat(t345, [4000, 3000], 1, 5000)).toEqual([
      'walls[0].openings[0].width: Otwór wychodzi poza ścianę 1 (długość 5000 mm)',
    ]);
    const t33: [number, number][] = [
      [0, 0],
      [3000, 0],
      [0, 3000],
    ];
    expect(trojkat(t33, [3000, 3000], 3042, 1200)).toEqual([]);
    expect(trojkat(t33, [3000, 3000], 3043, 1200)).toEqual([
      'walls[0].openings[0].width: Otwór wychodzi poza ścianę 1 (długość 4242 mm)',
    ]);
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

describe('schemat 8 — zieleń (E3-03, ADR-023)', () => {
  const drzewo = {
    id: 'drzewo-1',
    type: 'tree',
    pos: [5000, 30_000],
    rot: 4500,
    size: [4000, 4000],
    kind: 'conifer',
    height: 12_000,
  };
  const krzew = {
    id: 'krzew-1',
    type: 'shrub',
    pos: [2000, 30_000],
    rot: 0,
    size: [1500, 1500],
    height: 1500,
  };

  it('wersja schematu 18 (ADR-049, ADR-050)', () => {
    expect(WERSJA_SCHEMATU).toBe(18);
  });

  it('projekt z drzewem i krzewem jest poprawny; addObject z drzewem w historii też', () => {
    const p = zmien((x) => {
      x.objects.push(drzewo as never, krzew as never);
      x.history.push({
        time: '2026-10-29T10:00:00.000Z',
        op: { type: 'addObject', object: drzewo },
      } as never);
    });
    expect(bledy(p)).toEqual([]);
  });

  it('drzewo i krzew: pola obce, ułamkowe mm i nierówne boki — odrzucone', () => {
    const z = (o: object) => bledy(zmien((x) => void x.objects.push(o as never))).join('; ');
    expect(z({ ...drzewo, roof: { type: 'flat' } })).toMatch(/roof/);
    expect(z({ ...krzew, elevation: 0 })).toMatch(/elevation/);
    expect(z({ ...drzewo, size: [4000.5, 4000.5] })).toMatch(/size/);
    expect(z({ ...krzew, size: [1500, 2000] })).toMatch(/średnica/);
    expect(z({ ...krzew, height: undefined })).toMatch(/height/);
  });

  it('setAttributes przyjmuje rodzaj drzewa; nieznany rodzaj — odrzucony', () => {
    for (const kind of ['deciduous', 'conifer']) {
      expect(
        OperacjaSchemat.safeParse({ type: 'setAttributes', id: 'drzewo-1', attributes: { kind } })
          .success,
      ).toBe(true);
    }
    expect(
      OperacjaSchemat.safeParse({
        type: 'setAttributes',
        id: 'drzewo-1',
        attributes: { kind: 'palm' },
      }).success,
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
