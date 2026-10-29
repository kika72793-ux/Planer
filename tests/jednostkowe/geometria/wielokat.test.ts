import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import {
  boki,
  czyProsty,
  czyWielokatWWielokacie,
  dlugosciBokow,
  katyWewnetrzne,
  obwiednia,
  obwod,
  odlegloscOdBrzegu,
  odlegloscWielokatow,
  odsunWielokat,
  orientacja,
  pole,
  poleZeZnakiem,
  polozeniePunktu,
  prostokat,
  type Wielokat,
} from '@/geometria/wielokat';
import { formatujPole } from '@/wspolne/jednostki';

const DEMO: Wielokat = [
  [0, 0],
  [20_800, 0],
  [20_800, 48_100],
  [0, 48_100],
];

/** Działka w kształcie „L” (wklęsła w wierzchołku [10000, 10000]). */
const L: Wielokat = [
  [0, 0],
  [20_000, 0],
  [20_000, 10_000],
  [10_000, 10_000],
  [10_000, 30_000],
  [0, 30_000],
];

const odwroc = (w: Wielokat): Wielokat => [...w].reverse();

describe('pole, obwód, orientacja', () => {
  it('działka demo 20,80 × 48,10 m ma 1000,48 m²', () => {
    expect(pole(DEMO)).toBe(1_000_480_000);
    expect(formatujPole(pole(DEMO))).toBe('1000,48 m²');
    expect(obwod(DEMO)).toBe(2 * (20_800 + 48_100));
    expect(dlugosciBokow(DEMO)).toEqual([20_800, 48_100, 20_800, 48_100]);
  });

  it('wielokąt wklęsły (L)', () => {
    expect(pole(L)).toBe(20_000 * 10_000 + 10_000 * 20_000);
  });

  it('orientacja i znak pola', () => {
    expect(orientacja(DEMO)).toBe('przeciwnie');
    expect(orientacja(odwroc(DEMO))).toBe('zgodnie');
    expect(poleZeZnakiem(odwroc(DEMO))).toBe(-pole(DEMO));
    expect(
      orientacja([
        [0, 0],
        [5, 0],
        [10, 0],
      ]),
    ).toBe('zdegenerowany');
  });

  it('wierzchołki współliniowe nie zmieniają pola', () => {
    const zDodatkowym: Wielokat = [[0, 0], [10_400, 0], ...DEMO.slice(1)];
    expect(pole(zDodatkowym)).toBe(pole(DEMO));
    expect(katyWewnetrzne(zDodatkowym)[1]).toBeCloseTo(180, 10);
  });

  it('własności pola: przesunięcie, przesunięcie cykliczne wierzchołków, odwrócenie', () => {
    const wsp = fc.integer({ min: -50_000, max: 50_000 });
    fc.assert(
      fc.property(
        fc.array(fc.tuple(wsp, wsp), { minLength: 3, maxLength: 10 }),
        wsp,
        wsp,
        (w, dx, dy) => {
          const przesuniety = w.map(([x, y]) => [x + dx, y + dy] as Punkt);
          expect(poleZeZnakiem(przesuniety)).toBe(poleZeZnakiem(w));
          expect(poleZeZnakiem([...w.slice(1), w[0] as Punkt])).toBe(poleZeZnakiem(w));
          expect(poleZeZnakiem(odwroc(w)) + poleZeZnakiem(w)).toBe(0);
        },
      ),
    );
  });

  it('obwiednia', () => {
    expect(obwiednia(L)).toEqual({ min: [0, 0], max: [20_000, 30_000] });
  });

  it('boki zamykają wielokąt', () => {
    expect(boki(DEMO).at(-1)).toEqual([
      [0, 48_100],
      [0, 0],
    ]);
  });
});

describe('kąty wewnętrzne', () => {
  it('prostokąt: 4 × 90°, w obu orientacjach', () => {
    for (const w of [DEMO, odwroc(DEMO)]) {
      for (const k of katyWewnetrzne(w)) expect(k).toBeCloseTo(90, 10);
    }
  });

  it('L: jeden wierzchołek wklęsły 270°, suma (n − 2) · 180°', () => {
    const katy = katyWewnetrzne(L);
    expect(katy[3]).toBeCloseTo(270, 10);
    expect(katy.reduce((s, k) => s + k, 0)).toBeCloseTo(4 * 180, 8);
    const odwrocone = katyWewnetrzne(odwroc(L));
    expect(odwrocone.reduce((s, k) => s + k, 0)).toBeCloseTo(4 * 180, 8);
  });

  it('trójkąt prostokątny 3-4-5', () => {
    const katy = katyWewnetrzne([
      [0, 0],
      [4000, 0],
      [0, 3000],
    ]);
    expect(katy[0]).toBeCloseTo(90, 10);
    expect(katy[1]).toBeCloseTo((Math.atan2(3, 4) * 180) / Math.PI, 10);
  });
});

describe('położenie punktu', () => {
  it.each<[Punkt, string]>([
    [[10_000, 20_000], 'wewnatrz'],
    [[0, 20_000], 'na-krawedzi'],
    [[20_800, 48_100], 'na-krawedzi'],
    [[-1, 20_000], 'na-zewnatrz'],
    [[20_801, 0], 'na-zewnatrz'],
  ])('prostokąt: %j → %s', (p, oczekiwane) => {
    expect(polozeniePunktu(p, DEMO)).toBe(oczekiwane);
    expect(polozeniePunktu(p, odwroc(DEMO))).toBe(oczekiwane);
  });

  it.each<[Punkt, string]>([
    [[5000, 5000], 'wewnatrz'],
    [[15_000, 20_000], 'na-zewnatrz'], // we wcięciu „L”
    [[15_000, 10_000], 'na-krawedzi'],
    [[10_000, 10_000], 'na-krawedzi'], // wierzchołek wklęsły
    [[5000, 10_000], 'wewnatrz'], // na wysokości wierzchołka (promień przez wierzchołek)
    [[25_000, 10_000], 'na-zewnatrz'],
  ])('L: %j → %s', (p, oczekiwane) => {
    expect(polozeniePunktu(p, L)).toBe(oczekiwane);
  });
});

describe('czyProsty', () => {
  it('prostokąt, L i trójkąt są proste', () => {
    expect(czyProsty(DEMO)).toBe(true);
    expect(czyProsty(L)).toBe(true);
    expect(czyProsty(odwroc(L))).toBe(true);
  });

  it.each<[string, Wielokat]>([
    [
      'za mało wierzchołków',
      [
        [0, 0],
        [1, 0],
      ],
    ],
    [
      'zerowe pole',
      [
        [0, 0],
        [5, 0],
        [10, 0],
      ],
    ],
    [
      'ósemka (przecięcie boków)',
      [
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ],
    ],
    [
      'powtórzony wierzchołek',
      [
        [0, 0],
        [10, 0],
        [10, 0],
        [10, 10],
      ],
    ],
    [
      'zawracanie po boku',
      [
        [0, 0],
        [10, 0],
        [5, 0],
        [5, 10],
      ],
    ],
    [
      'wierzchołek na boku niesąsiednim',
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [5, 0],
        [0, 10],
      ],
    ],
  ])('%s → nie jest prosty', (_, w) => {
    expect(czyProsty(w)).toBe(false);
  });

  it('wierzchołek współliniowy (także pierwszy) jest dozwolony', () => {
    expect(
      czyProsty([
        [0, 0],
        [10, 0],
        [10, 10],
        [-5, 0],
      ]),
    ).toBe(true);
    expect(
      czyProsty([
        [0, 0],
        [5, 0],
        [10, 0],
        [10, 10],
      ]),
    ).toBe(true);
  });
});

describe('odległości wielokątów', () => {
  const dom = prostokat([5400, 12_000], [10_000, 10_000], 0);

  it('dom demo: odległość od brzegu działki to 5,40 m (granica zachodnia)', () => {
    expect(Math.min(...dom.map((p) => odlegloscOdBrzegu(p, DEMO)))).toBe(5400);
  });

  it('rozłączne, stykające się, przecinające, jeden w drugim', () => {
    const garaz = prostokat([16_400, 12_000], [3000, 6000], 0);
    expect(odlegloscWielokatow(dom, garaz)).toBe(1000);
    expect(odlegloscWielokatow(dom, prostokat([15_400, 12_000], [3000, 6000], 0))).toBe(0);
    expect(odlegloscWielokatow(dom, prostokat([15_000, 12_000], [3000, 6000], 0))).toBe(0);
    expect(odlegloscWielokatow(DEMO, dom)).toBe(0);
    expect(odlegloscWielokatow(dom, DEMO)).toBe(0);
  });

  it('obiekt przy wklęsłym narożniku L', () => {
    const kwadrat = prostokat([12_000, 12_000], [2000, 2000], 0);
    expect(odlegloscWielokatow(kwadrat, L)).toBe(2000);
  });

  it('pusty wielokąt nie ma odległości', () => {
    expect(odlegloscWielokatow([], dom)).toBe(Infinity);
  });
});

describe('prostokąt obiektu (ADR-004)', () => {
  it('bez obrotu: narożniki całkowite, obieg przeciwny do wskazówek zegara', () => {
    const p = prostokat([5400, 12_000], [10_000, 8000], 0);
    expect(p).toEqual([
      [5400, 12_000],
      [15_400, 12_000],
      [15_400, 20_000],
      [5400, 20_000],
    ]);
    expect(orientacja(p)).toBe('przeciwnie');
  });

  it('obrót o 90°, 180°, 270° wokół narożnika — dokładnie, bez −0', () => {
    expect(prostokat([0, 0], [10, 5], 9000)).toEqual([
      [0, 0],
      [0, 10],
      [-5, 10],
      [-5, 0],
    ]);
    expect(prostokat([0, 0], [10, 5], 18_000)).toEqual([
      [0, 0],
      [-10, 0],
      [-10, -5],
      [0, -5],
    ]);
    expect(prostokat([0, 0], [10, 5], 27_000)[1]).toEqual([0, -10]);
    expect(prostokat([0, 0], [10, 5], -9000)).toEqual(prostokat([0, 0], [10, 5], 27_000));
  });

  it('obrót o 30°: pole i długości boków bez zmian', () => {
    const p = prostokat([1000, 2000], [10_000, 8000], 3000);
    expect(pole(p)).toBeCloseTo(80_000_000, 3);
    expect(dlugosciBokow(p).map((d) => Math.round(d))).toEqual([10_000, 8000, 10_000, 8000]);
    expect(p[1]?.[0]).toBeCloseTo(1000 + 10_000 * Math.cos(Math.PI / 6), 6);
  });
});

const L6: Wielokat = [
  [0, 0],
  [12_000, 0],
  [12_000, 6000],
  [7000, 6000],
  [7000, 10_000],
  [0, 10_000],
];
const U8: Wielokat = [
  [0, 0],
  [12_000, 0],
  [12_000, 8000],
  [8000, 8000],
  [8000, 4000],
  [4000, 4000],
  [4000, 8000],
  [0, 8000],
];

describe('odsunWielokat (E2-11, ADR-020)', () => {
  it('„L” o 500 mm: ostre naroża (także w narożniku wklęsłym), wierzchołki całkowite', () => {
    expect(odsunWielokat(L6, 500)).toEqual([
      [-500, -500],
      [12_500, -500],
      [12_500, 6500],
      [7500, 6500],
      [7500, 10_500],
      [-500, 10_500],
    ]);
  });

  it('o 0 — ten sam wielokąt; obieg zgodny z zegarem — też na zewnątrz', () => {
    expect(odsunWielokat(L6, 0)).toEqual(L6);
    const cw = [...L6].reverse();
    expect(pole(odsunWielokat(cw, 500))).toBe(pole(odsunWielokat(L6, 500)));
  });

  it('bok k wyniku leży na prostej boku k przesuniętej o d (trójkąt z bokiem ukośnym)', () => {
    const t: Wielokat = [
      [0, 0],
      [4000, 0],
      [0, 3000],
    ];
    const o = odsunWielokat(t, 1000);
    boki(t).forEach(([a, b], k) => {
      const p = o[k] as Punkt;
      const q = o[(k + 1) % o.length] as Punkt;
      for (const x of [p, q]) {
        // Odległość ze znakiem od prostej boku (na zewnątrz dodatnia).
        const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const odl = ((b[1] - a[1]) * (x[0] - a[0]) - (b[0] - a[0]) * (x[1] - a[1])) / dl;
        expect(odl).toBeCloseTo(1000, 6);
      }
    });
  });

  it('wąskie wcięcie „U” (4 m) przy odsunięciu > 2 m — wynik nie jest prosty', () => {
    expect(czyProsty(odsunWielokat(U8, 1999))).toBe(true);
    expect(czyProsty(odsunWielokat(U8, 2001))).toBe(false);
  });

  it('własność: prostokąt odsunięty o d to prostokąt powiększony o d z każdej strony', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 50_000 }),
        fc.integer({ min: 1, max: 50_000 }),
        fc.integer({ min: 0, max: 5000 }),
        (w, h, d) => {
          expect(odsunWielokat(prostokat([0, 0], [w, h], 0), d)).toEqual([
            [0 - d, 0 - d],
            [w + d, 0 - d],
            [w + d, h + d],
            [0 - d, h + d],
          ]);
        },
      ),
    );
  });
});

describe('czyWielokatWWielokacie (E2-11, ADR-020)', () => {
  const kw = (x: number, y: number, a: number, b = a): Wielokat => [
    [x, y],
    [x + a, y],
    [x + a, y + b],
    [x, y + b],
  ];

  it('w środku, na brzegu (styk), poza i częściowo poza', () => {
    expect(czyWielokatWWielokacie(kw(1000, 1000, 1000), L6)).toBe(true);
    expect(czyWielokatWWielokacie(kw(0, 0, 1000), L6)).toBe(true);
    expect(czyWielokatWWielokacie(L6, L6)).toBe(true);
    expect(czyWielokatWWielokacie(kw(8000, 7000, 1000), L6)).toBe(false);
    expect(czyWielokatWWielokacie(kw(6000, 5000, 3000), L6)).toBe(false);
  });

  it('narożniki w ramionach „U”, ale wielokąt przykrywa wcięcie — nie', () => {
    expect(czyWielokatWWielokacie(kw(1000, 5000, 10_000, 2000), U8)).toBe(false);
    // Trójkąt w samym wcięciu: wierzchołki na brzegu „U”, boki tylko się stykają — rozstrzyga
    // środek boku (4000, 8000)–(8000, 8000), który leży poza „U”.
    const wWycieciu: Wielokat = [
      [4000, 8000],
      [6000, 4000],
      [8000, 8000],
    ];
    expect(czyWielokatWWielokacie(wWycieciu, U8)).toBe(false);
  });

  it('wierzchołek b ściśle wewnątrz a — nie (a większy od b)', () => {
    expect(czyWielokatWWielokacie(kw(-1000, -1000, 20_000), L6)).toBe(false);
  });

  it('wielokąt wklęsły w wypukłym i bok a nad wierzchołkiem wklęsłym b', () => {
    expect(czyWielokatWWielokacie(L6, kw(0, 0, 12_000, 10_000))).toBe(true);
    // Odcinek (4000, 8000)–(8000, 8000) jest otworem „U”: trójkąt z tym bokiem wychodzi poza.
    const t: Wielokat = [
      [3000, 8000],
      [4000, 8000],
      [8000, 8000],
      [9000, 8000],
      [6000, 2000],
    ];
    expect(czyWielokatWWielokacie(t, U8)).toBe(false);
  });

  it('a zdegenerowany (bok zerowy) nie psuje testu', () => {
    const z: Wielokat = [
      [1000, 1000],
      [1000, 1000],
      [2000, 1000],
      [2000, 2000],
    ];
    expect(czyWielokatWWielokacie(z, L6)).toBe(true);
  });
});
