import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import {
  KOMUNIKAT_SAMOPRZECIECIE,
  OPIS_UKLADU,
  cofnijPunkt,
  dlugoscMm,
  dodajPunkt,
  formatujRoznice,
  opiszPomiar,
  poleMm2,
  porownajZBokiem,
  przyciagnij,
  pustyPomiar,
  zakonczPomiar,
  type StanPomiaru,
} from '@/widok2d/pomiar';

// E11-05a: wzorce liczone ręcznie (metry → mm), niezależnie od kodu.
const K: { nazwa: string; punkty: Punkt[]; poleM2: number; obwodMm: number }[] = [
  // 10 × 5 m: 10·5 = 50; 2·(10+5) = 30
  {
    nazwa: 'prostokąt',
    punkty: [
      [0, 0],
      [10_000, 0],
      [10_000, 5000],
      [0, 5000],
    ],
    poleM2: 50,
    obwodMm: 30_000,
  },
  // 3-4-5: ½·4·3 = 6; 3+4+5 = 12
  {
    nazwa: 'trójkąt 3-4-5',
    punkty: [
      [0, 0],
      [4000, 0],
      [0, 3000],
    ],
    poleM2: 6,
    obwodMm: 12_000,
  },
  // L: 6·2 + 2·3 = 18; 6+2+4+3+2+5 = 22
  {
    nazwa: 'L',
    punkty: [
      [0, 0],
      [6000, 0],
      [6000, 2000],
      [2000, 2000],
      [2000, 5000],
      [0, 5000],
    ],
    poleM2: 18,
    obwodMm: 22_000,
  },
  // trapez: ½(8+4)·4 = 24; 8 + 4 + 2·√(2²+4²) = 12 + 8,944272 = 20,944 m
  {
    nazwa: 'trapez',
    punkty: [
      [0, 0],
      [8000, 0],
      [6000, 4000],
      [2000, 4000],
    ],
    poleM2: 24,
    obwodMm: 20_944,
  },
  // „domek”: 4·3 + ½·4·1,5 = 15; 4 + 3 + 3 + 2·2,5 = 15 (boki dachu √(2²+1,5²) = 2,5)
  {
    nazwa: 'pięciokąt',
    punkty: [
      [0, 0],
      [4000, 0],
      [4000, 3000],
      [2000, 4500],
      [0, 3000],
    ],
    poleM2: 15,
    obwodMm: 15_000,
  },
];

describe('pomiar: długość i pole = wzorzec ręczny', () => {
  it.each(K)('$nazwa', ({ punkty, poleM2, obwodMm }) => {
    expect(poleMm2(punkty)).toBe(poleM2 * 1_000_000);
    expect(poleMm2([...punkty].reverse())).toBe(poleM2 * 1_000_000);
    expect(dlugoscMm(punkty, true)).toBe(obwodMm);
    const stan: StanPomiaru = { rodzaj: 'pole', punkty, zakonczony: true };
    const o = opiszPomiar(stan, []);
    expect(o.poleMm2).toBe(poleM2 * 1_000_000);
    expect(o.dlugoscMm).toBe(obwodMm);
    expect(o.tekst).toContain(`${poleM2},00 m²`);
    expect(o.tekst).toContain(OPIS_UKLADU);
  });

  it('łamana: 3 m + 4 m = 7 m, odcinki 3,00 m i 4,00 m', () => {
    const o = opiszPomiar(
      {
        rodzaj: 'dlugosc',
        punkty: [
          [0, 0],
          [3000, 0],
          [3000, 4000],
        ],
        zakonczony: false,
      },
      [],
    );
    expect(o.dlugoscMm).toBe(7000);
    expect(o.odcinkiMm).toEqual([3000, 4000]);
    expect(o.tekst).toContain('7,00 m');
    expect(o.tekst).toContain('długość w układzie PL-1992, jak w ewidencji');
  });

  it('wielokąt samoprzecinający się: komunikat zamiast pola', () => {
    const bowtie: Punkt[] = [
      [0, 0],
      [4000, 4000],
      [4000, 0],
      [0, 4000],
    ];
    expect(poleMm2(bowtie)).toBeNull();
    const o = opiszPomiar({ rodzaj: 'pole', punkty: bowtie, zakonczony: false }, []);
    expect(o.poleMm2).toBeNull();
    expect(o.tekst).toBeNull();
    expect(o.komunikat).toBe(KOMUNIKAT_SAMOPRZECIECIE);
  });

  it('za mało punktów: komunikat', () => {
    expect(opiszPomiar(pustyPomiar('dlugosc'), []).komunikat).toMatch(/2 punkty/);
    expect(
      opiszPomiar(
        {
          rodzaj: 'pole',
          punkty: [
            [0, 0],
            [1, 1],
          ],
          zakonczony: false,
        },
        [],
      ).komunikat,
    ).toMatch(/3 punkty/);
  });
});

describe('pomiar: przyciąganie', () => {
  const granica: Punkt[] = [
    [0, 0],
    [10_000, 0],
    [10_000, 8000],
    [0, 8000],
  ];
  it('w promieniu daje dokładnie wierzchołek, poza nim punkt zaokrąglony do mm', () => {
    expect(przyciagnij([10_040.4, 20.6], granica, 100)).toEqual([10_000, 0]);
    expect(przyciagnij([10_300.4, 20.6], granica, 100)).toEqual([10_300, 21]);
  });
  it('wyłączone — bez przyciągania', () => {
    expect(przyciagnij([10_040, 20], granica, 100, false)).toEqual([10_040, 20]);
  });
  it('najbliższy z dwóch wierzchołków', () => {
    expect(
      przyciagnij(
        [60, 0],
        [
          [0, 0],
          [100, 0],
        ],
        100,
      ),
    ).toEqual([100, 0]);
  });
});

describe('pomiar: różnica względem boku granicy', () => {
  const granica: Punkt[] = [
    [0, 0],
    [10_000, 0],
    [10_000, 8000],
    [0, 8000],
  ];
  it('(pomiar − bok) / bok w setnych procenta; wybiera najbliższy bok', () => {
    // 10 052 vs 10 000: +52 / 10 000 = +0,52 %
    const a = porownajZBokiem([0, 100], [10_052, 100], granica);
    expect(a).toMatchObject({ bok: 0, dlugoscBokuMm: 10_000, roznicaSetnePromila: 52 });
    // 7 996 vs 8 000 (bok prawy): −4 / 8 000 = −0,05 %
    const b = porownajZBokiem([9900, 0], [9900, 7996], granica);
    expect(b).toMatchObject({ bok: 1, dlugoscBokuMm: 8000, roznicaSetnePromila: -5 });
    expect(b?.tekst).toContain('8,00 m');
  });
  it('zaokrągla do setnych procenta, 0 → bez znaku', () => {
    expect(porownajZBokiem([0, 0], [10_000, 0], granica)?.roznicaSetnePromila).toBe(0);
    expect(formatujRoznice(52)).toBe('+0,52 %');
    expect(formatujRoznice(-7)).toBe('−0,07 %');
    expect(formatujRoznice(0)).toBe('0,00 %');
    expect(formatujRoznice(-1234)).toBe('−12,34 %');
  });
  it('opis odcinka z dwóch punktów zawiera porównanie; łamana i pole — nie', () => {
    const o = opiszPomiar(
      {
        rodzaj: 'dlugosc',
        punkty: [
          [0, 0],
          [10_052, 0],
        ],
        zakonczony: true,
      },
      granica,
    );
    expect(o.porownanie?.roznicaSetnePromila).toBe(52);
    expect(o.tekst).toContain('+0,52 %');
    const l = opiszPomiar(
      {
        rodzaj: 'dlugosc',
        punkty: [
          [0, 0],
          [5000, 0],
          [5000, 5000],
        ],
        zakonczony: true,
      },
      granica,
    );
    expect(l.porownanie).toBeNull();
  });
  it('brak granicy — bez porównania', () => {
    expect(porownajZBokiem([0, 0], [1, 1], [])).toBeNull();
  });
});

describe('pomiar: stan (Esc, Backspace)', () => {
  it('dodawanie zaokrągla do mm, pomija ten sam punkt', () => {
    let s = pustyPomiar('dlugosc');
    s = dodajPunkt(s, [10.4, 20.6]);
    s = dodajPunkt(s, [10, 21]);
    expect(s.punkty).toEqual([[10, 21]]);
  });
  it('Backspace cofa po jednym punkcie i wznawia zakończony pomiar', () => {
    let s = pustyPomiar('pole');
    for (const p of [
      [0, 0],
      [1000, 0],
      [0, 1000],
    ] as Punkt[])
      s = dodajPunkt(s, p);
    s = zakonczPomiar(s).stan;
    expect(s.zakonczony).toBe(true);
    expect(dodajPunkt(s, [5, 5])).toBe(s);
    s = cofnijPunkt(s);
    expect(s.punkty).toHaveLength(2);
    expect(s.zakonczony).toBe(false);
    expect(cofnijPunkt(pustyPomiar('pole')).punkty).toEqual([]);
  });
  it('Esc: pierwszy kończy z wynikiem, drugi (lub za mało punktów) wychodzi', () => {
    let s = pustyPomiar('dlugosc');
    expect(zakonczPomiar(s).wyjscie).toBe(true);
    s = dodajPunkt(dodajPunkt(s, [0, 0]), [1000, 0]);
    const k = zakonczPomiar(s);
    expect(k).toMatchObject({ wyjscie: false, stan: { zakonczony: true } });
    expect(zakonczPomiar(k.stan).wyjscie).toBe(true);
  });
});
