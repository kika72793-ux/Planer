import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  czyWolne,
  indeksPrzeszkod,
  KOMORKA_INDEKSU,
  MAKS_PODKROK,
  odlegloscOdPrzeszkody,
  przeszkodyWPoblizu,
  przesunKolo,
  torKola,
  TOLERANCJA_WOLNEGO,
  type IndeksPrzeszkod,
  type LicznikSprawdzen,
  type Przeszkoda,
} from '@/geometria/kolizje';
import { odlegloscOdcinkow, odlegloscPunktOdcinek, type Punkt } from '@/geometria/odcinki';
import { boki, polozeniePunktu, prostokat } from '@/geometria/wielokat';

const R = 250;

function prostokatOsiowy(x0: number, y0: number, x1: number, y1: number): Przeszkoda {
  return {
    rodzaj: 'wielokat',
    punkty: [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
  };
}

function odcinek(a: Punkt, b: Punkt): Przeszkoda {
  return { rodzaj: 'odcinek', a, b };
}

function kolo(srodek: Punkt, promien: number): Przeszkoda {
  return { rodzaj: 'kolo', srodek, promien };
}

/** Czy odcinek toru s → e dotyka przeszkody (przecięcie albo wejście do wnętrza). */
function torDotyka(s: Punkt, e: Punkt, o: Przeszkoda): boolean {
  switch (o.rodzaj) {
    case 'odcinek':
      return odlegloscOdcinkow(s, e, o.a, o.b) === 0;
    case 'kolo':
      return odlegloscPunktOdcinek(o.srodek, s, e) <= o.promien;
    case 'wielokat':
      return (
        polozeniePunktu(s, o.punkty) !== 'na-zewnatrz' ||
        boki(o.punkty).some(([a, b]) => odlegloscOdcinkow(s, e, a, b) === 0)
      );
  }
}

function wolneLiniowo(lista: readonly Przeszkoda[], p: Punkt, r: number): boolean {
  return lista.every((o) => odlegloscOdPrzeszkody(p, o) >= r - TOLERANCJA_WOLNEGO);
}

describe('odlegloscOdPrzeszkody', () => {
  const kwadrat = prostokatOsiowy(0, 0, 1000, 1000);
  const kwadratZgodny: Przeszkoda = {
    rodzaj: 'wielokat',
    punkty: [
      [0, 0],
      [0, 1000],
      [1000, 1000],
      [1000, 0],
    ],
  };
  // „L” — wklęsły: wcięcie [500, 1000] × [500, 1000] jest poza wielokątem.
  const litL: Przeszkoda = {
    rodzaj: 'wielokat',
    punkty: [
      [0, 0],
      [1000, 0],
      [1000, 500],
      [500, 500],
      [500, 1000],
      [0, 1000],
    ],
  };

  it('wielokąt: 0 we wnętrzu i na brzegu, odległość od brzegu na zewnątrz (oba obiegi)', () => {
    for (const w of [kwadrat, kwadratZgodny]) {
      expect(odlegloscOdPrzeszkody([500, 500], w)).toBe(0);
      expect(odlegloscOdPrzeszkody([1000, 300], w)).toBe(0);
      expect(odlegloscOdPrzeszkody([0, 0], w)).toBe(0);
      expect(odlegloscOdPrzeszkody([1300, 500], w)).toBe(300);
      expect(odlegloscOdPrzeszkody([-300, -400], w)).toBe(500);
    }
  });

  it('wielokąt wklęsły: punkt we wcięciu jest na zewnątrz', () => {
    expect(odlegloscOdPrzeszkody([800, 800], litL)).toBe(300);
    expect(odlegloscOdPrzeszkody([700, 600], litL)).toBe(100);
    expect(odlegloscOdPrzeszkody([250, 750], litL)).toBe(0);
  });

  it('koło: 0 w środku i na okręgu, poza nim odległość od okręgu', () => {
    const k = kolo([100, 100], 200);
    expect(odlegloscOdPrzeszkody([100, 100], k)).toBe(0);
    expect(odlegloscOdPrzeszkody([300, 100], k)).toBe(0);
    expect(odlegloscOdPrzeszkody([100, 150], k)).toBe(0);
    expect(odlegloscOdPrzeszkody([400, 500], k)).toBeCloseTo(300, 9);
    expect(odlegloscOdPrzeszkody([5, 5], kolo([0, 0], 0))).toBeCloseTo(Math.SQRT2 * 5, 9);
  });

  it('odcinek: odległość od najbliższego punktu, także od końca', () => {
    const o = odcinek([0, 0], [1000, 0]);
    expect(odlegloscOdPrzeszkody([500, 0], o)).toBe(0);
    expect(odlegloscOdPrzeszkody([500, -250], o)).toBe(250);
    expect(odlegloscOdPrzeszkody([1300, 400], o)).toBe(500);
    expect(odlegloscOdPrzeszkody([3, 4], odcinek([0, 0], [0, 0]))).toBe(5);
  });
});

describe('indeksPrzeszkod i przeszkodyWPoblizu', () => {
  it('odrzuca niepoprawne przeszkody i komórkę (błąd programisty)', () => {
    expect(() =>
      indeksPrzeszkod([
        {
          rodzaj: 'wielokat',
          punkty: [
            [0, 0],
            [1, 1],
          ],
        },
      ]),
    ).toThrow();
    expect(() =>
      indeksPrzeszkod([
        {
          rodzaj: 'wielokat',
          punkty: [
            [0, 0],
            [1, NaN],
            [2, 0],
          ],
        },
      ]),
    ).toThrow();
    expect(() => indeksPrzeszkod([kolo([0, 0], -1)])).toThrow();
    expect(() => indeksPrzeszkod([kolo([Infinity, 0], 1)])).toThrow();
    expect(() => indeksPrzeszkod([kolo([0, 0], NaN)])).toThrow();
    expect(() => indeksPrzeszkod([odcinek([0, 0], [NaN, 0])])).toThrow();
    expect(() => indeksPrzeszkod([], 0)).toThrow();
    expect(() => indeksPrzeszkod([], NaN)).toThrow();
  });

  it('domyślna komórka 2000 mm; przeszkoda w kilku komórkach zwracana raz', () => {
    const i = indeksPrzeszkod([odcinek([-3000, 0], [3000, 0])]);
    expect(i.komorka).toBe(KOMORKA_INDEKSU);
    expect(i.komorki.size).toBe(4);
    expect(przeszkodyWPoblizu(i, [0, 0], 5000)).toHaveLength(1);
    expect(przeszkodyWPoblizu(i, [0, 1000], 999)).toHaveLength(0);
  });

  it('przeszkoda rozległa (ponad 4096 komórek) i szerokie zapytanie dają te same wyniki', () => {
    const duzy = prostokatOsiowy(0, 0, 100, 100);
    const maly = kolo([10, 10], 1);
    const i = indeksPrzeszkod([duzy, maly], 1);
    expect(i.rozlegle).toEqual([0]);
    expect(przeszkodyWPoblizu(i, [50, 50], 10)).toEqual([duzy]);
    expect(przeszkodyWPoblizu(i, [10, 10], 2)).toEqual([duzy, maly]);
    expect(przeszkodyWPoblizu(i, [500, 500], 1000)).toEqual([duzy, maly]);
    expect(przeszkodyWPoblizu(i, [5000, 5000], 10)).toEqual([]);
  });

  it('własność: indeks zwraca te same kolizje co przeszukanie liniowe', () => {
    const wsp = fc.integer({ min: -30_000, max: 30_000 });
    const punkt = fc.tuple(wsp, wsp);
    const przeszkoda: fc.Arbitrary<Przeszkoda> = fc.oneof(
      fc.tuple(punkt, fc.integer({ min: 0, max: 3000 })).map(([s, r]) => kolo(s, r)),
      fc.tuple(punkt, punkt).map(([a, b]) => odcinek(a, b)),
      fc
        .tuple(
          punkt,
          fc.integer({ min: 30, max: 8000 }),
          fc.integer({ min: 30, max: 8000 }),
          fc.integer({ min: 0, max: 35_999 }),
        )
        .map(([p, w, h, rot]) => ({
          rodzaj: 'wielokat' as const,
          punkty: prostokat(p, [w, h], rot),
        })),
    );
    fc.assert(
      fc.property(
        fc.array(przeszkoda, { maxLength: 30 }),
        fc.array(fc.tuple(punkt, fc.integer({ min: 1, max: 5000 })), {
          minLength: 1,
          maxLength: 10,
        }),
        fc.constantFrom(500, 2000, 7000),
        (lista, zapytania, komorka) => {
          const i = indeksPrzeszkod(lista, komorka);
          for (const [p, r] of zapytania) {
            const liniowo = lista.filter((o) => odlegloscOdPrzeszkody(p, o) < r);
            const zIndeksu = przeszkodyWPoblizu(i, p, r).filter(
              (o) => odlegloscOdPrzeszkody(p, o) < r,
            );
            expect(zIndeksu).toEqual(liniowo);
            expect(czyWolne(i, p, r)).toBe(wolneLiniowo(lista, p, r));
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('czyWolne', () => {
  const i = indeksPrzeszkod([odcinek([-1000, 0], [1000, 0])]);

  it('próg r: odległość r jest wolna, r − 1 nie', () => {
    expect(czyWolne(i, [0, -R], R)).toBe(true);
    expect(czyWolne(i, [0, -R + 1e-7], R)).toBe(true);
    expect(czyWolne(i, [0, -(R - 1)], R)).toBe(false);
    expect(czyWolne(indeksPrzeszkod([]), [0, 0], R)).toBe(true);
  });

  it('promień niedodatni lub nieskończony to błąd programisty', () => {
    expect(() => czyWolne(i, [0, 0], 0)).toThrow();
    expect(() => czyWolne(i, [0, 0], NaN)).toThrow();
    expect(() => przesunKolo(i, [0, -R], [1, 0], -1)).toThrow();
  });
});

describe('przesunKolo', () => {
  it('bez przeszkód: pełny ruch; ruch zerowy i nieskończony — bez zmiany', () => {
    const i = indeksPrzeszkod([]);
    const p = przesunKolo(i, [0, 0], [3000, -4000], R);
    expect(p[0]).toBeCloseTo(3000, 9);
    expect(p[1]).toBeCloseTo(-4000, 9);
    expect(przesunKolo(i, [1, 2], [0, 0], R)).toEqual([1, 2]);
    expect(przesunKolo(i, [1, 2], [Infinity, 0], R)).toEqual([1, 2]);
    expect(przesunKolo(i, [1, 2], [NaN, 0], R)).toEqual([1, 2]);
  });

  it('podkroki ≤ 100 mm (i < r dla małego promienia)', () => {
    const i = indeksPrzeszkod([]);
    const tor = torKola(i, [0, 0], [1000, 0], R);
    expect(tor).toHaveLength(11);
    expect(tor[1]?.[0]).toBeCloseTo(MAKS_PODKROK, 9);
    const torMaly = torKola(i, [0, 0], [100, 0], 20);
    expect(torMaly).toHaveLength(11);
  });

  describe('szczelina między ścianami 400 mm grubości, r = 250', () => {
    const sciany = (szczelina: number): IndeksPrzeszkod =>
      indeksPrzeszkod([
        prostokatOsiowy(-5000, 0, -szczelina / 2, 400),
        prostokatOsiowy(szczelina / 2, 0, 5000, 400),
      ]);

    it('502 mm — przechodzi (w osi i z przesunięciem ± 100 mm)', () => {
      const i = sciany(502);
      for (const x of [0, 100, -100]) {
        const p = przesunKolo(i, [x, -1000], [0, 3000], R);
        expect(p[1]).toBeGreaterThan(1500);
        expect(czyWolne(i, p, R)).toBe(true);
      }
    });

    it('498 mm — nie przechodzi, zatrzymanie przed szczeliną', () => {
      const i = sciany(498);
      for (const x of [0, 100, -100]) {
        const p = przesunKolo(i, [x, -1000], [0, 3000], R);
        expect(p[1]).toBeLessThan(0);
        expect(czyWolne(i, p, R)).toBe(true);
      }
    });
  });

  describe('ściana wzdłuż osi x (lico y = 0)', () => {
    const i = indeksPrzeszkod([prostokatOsiowy(-20_000, 0, 20_000, 400)]);

    it('ruch prostopadły zatrzymuje na odległości r od lica', () => {
      const p = przesunKolo(i, [0, -1000], [0, 5000], R);
      expect(p[0]).toBeCloseTo(0, 9);
      expect(p[1]).toBeCloseTo(-R, 6);
    });

    it('ruch ukośny ślizga: składowa równoległa zachowana', () => {
      for (const [dx, dy] of [
        [3000, 3000],
        [-4000, 1000],
        [1000, 6000],
      ] as const) {
        const p = przesunKolo(i, [0, -R], [dx, dy], R);
        expect(p[0]).toBeCloseTo(dx, 6);
        expect(p[1]).toBeCloseTo(-R, 6);
      }
    });
  });

  it('naroże wypukłe: ślizg wzdłuż lica i obejście naroża, tor wolny', () => {
    const i = indeksPrzeszkod([prostokatOsiowy(-5000, 0, 0, 400)]);
    const tor = torKola(i, [-1000, -R], [3000, 3000], R);
    const koniec = tor[tor.length - 1] as Punkt;
    expect(koniec[0]).toBeGreaterThan(R);
    expect(koniec[1]).toBeGreaterThan(0);
    for (const p of tor) expect(czyWolne(i, p, R)).toBe(true);
  });

  it('narożnik wklęsły 90°: zatrzymanie w (−r, −r) bez drgań', () => {
    const i = indeksPrzeszkod([
      prostokatOsiowy(-5000, 0, 400, 400),
      prostokatOsiowy(0, -5000, 400, 400),
    ]);
    let p = przesunKolo(i, [-2000, -2000], [5000, 5000], R);
    expect(p[0]).toBeCloseTo(-R, 6);
    expect(p[1]).toBeCloseTo(-R, 6);
    for (let k = 0; k < 10; k++) {
      const q = przesunKolo(i, p, [300, 200], R);
      expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBeLessThan(1e-6);
      p = q;
    }
  });

  it('narożnik wklęsły 30° z odcinków: brak wejścia i drgań', () => {
    const c = Math.cos(Math.PI / 6);
    const s = Math.sin(Math.PI / 6);
    const i = indeksPrzeszkod([
      odcinek([0, 0], [-5000, 0]),
      odcinek([0, 0], [-5000 * c, -5000 * s]),
    ]);
    // Dwusieczna klina: kierunek (−cos 15°, −sin 15°); najbliżej wierzchołka r / sin 15°.
    const dw: Punkt = [-Math.cos(Math.PI / 12), -Math.sin(Math.PI / 12)];
    const minOdWierzcholka = R / Math.sin(Math.PI / 12);
    let p: Punkt = [dw[0] * 3000, dw[1] * 3000];
    const pozycje: Punkt[] = [];
    for (let k = 0; k < 20; k++) {
      const tor = torKola(i, p, [-dw[0] * 2000, -dw[1] * 2000 + (k % 2 ? 300 : -300)], R);
      for (const q of tor) expect(czyWolne(i, q, R)).toBe(true);
      p = tor[tor.length - 1] as Punkt;
      pozycje.push(p);
    }
    expect(Math.hypot(...p)).toBeGreaterThanOrEqual(minOdWierzcholka - 1e-3);
    // Wewnątrz klina: pod osią x i nad drugą ścianą.
    expect(p[1]).toBeLessThan(0);
    expect(p[1]).toBeGreaterThan((p[0] * s) / c);
    // Brak drgań: ostatnie pozycje stoją w miejscu (różnica < 1 mm).
    const [a, b] = pozycje.slice(-3);
    expect(
      Math.hypot((a as Punkt)[0] - (b as Punkt)[0], (a as Punkt)[1] - (b as Punkt)[1]),
    ).toBeLessThan(1);
  });

  it('wychodzi z kontaktu z kołem i ślizga się po nim', () => {
    const i = indeksPrzeszkod([kolo([0, 0], 500)]);
    const tor = torKola(i, [-2000, -10], [8000, 0], R);
    const koniec = tor[tor.length - 1] as Punkt;
    expect(koniec[0]).toBeGreaterThan(1000);
    for (const p of tor) expect(czyWolne(i, p, R)).toBe(true);
  });

  it('start w przeszkodzie — podkrok odrzucany, pozycja bez zmiany', () => {
    const i = indeksPrzeszkod([kolo([0, 0], 500)]);
    expect(przesunKolo(i, [0, 0], [1000, 0], R)).toEqual([0, 0]);
    const w = indeksPrzeszkod([prostokatOsiowy(0, 0, 1000, 1000)]);
    expect(przesunKolo(w, [500, 500], [0, 50], R)).toEqual([500, 500]);
    const o = indeksPrzeszkod([odcinek([0, 0], [1000, 0])]);
    expect(przesunKolo(o, [500, 0], [10, 0], R)).toEqual([500, 0]);
    expect(przesunKolo(o, [500, -50], [0, 50], R)).toEqual([500, -50]);
  });

  describe('brak tunelowania: ruch 10 m w jednym wywołaniu', () => {
    it('przęsło 30 mm', () => {
      const i = indeksPrzeszkod([prostokatOsiowy(-5000, 0, 5000, 30)]);
      const p = przesunKolo(i, [0, -1000], [0, 10_000], R);
      expect(p[1]).toBeCloseTo(-R, 6);
      const q = przesunKolo(i, [0, 1030], [0, -10_000], R);
      expect(q[1]).toBeCloseTo(30 + R, 6);
    });

    it('odcinek granicy (grubość 0), także ukośnie', () => {
      const i = indeksPrzeszkod([odcinek([-5000, 0], [5000, 0])]);
      const p = przesunKolo(i, [0, -1000], [0, 10_000], R);
      expect(p[1]).toBeCloseTo(-R, 6);
      const q = przesunKolo(i, [0, -1000], [3000, 10_000], R);
      expect(q[1]).toBeLessThan(0);
      expect(czyWolne(i, q, R)).toBe(true);
    });
  });

  it('własność: z wolnego startu każda pozycja wolna, tor nie przecina przeszkód', () => {
    const wsp = fc.integer({ min: -5000, max: 5000 });
    const punkt = fc.tuple(wsp, wsp);
    const przeszkoda: fc.Arbitrary<Przeszkoda> = fc.oneof(
      fc.tuple(punkt, fc.integer({ min: 0, max: 800 })).map(([s, r]) => kolo(s, r)),
      fc.tuple(punkt, punkt).map(([a, b]) => odcinek(a, b)),
      fc
        .tuple(
          punkt,
          fc.integer({ min: 30, max: 3000 }),
          fc.integer({ min: 30, max: 400 }),
          fc.integer({ min: 0, max: 35_999 }),
        )
        .map(([p, w, h, rot]) => ({
          rodzaj: 'wielokat' as const,
          punkty: prostokat(p, [w, h], rot),
        })),
      fc
        .tuple(punkt, punkt, punkt)
        .filter(([a, b, c]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) !== 0)
        .map(([a, b, c]) => ({ rodzaj: 'wielokat' as const, punkty: [a, b, c] })),
    );
    const ruch = fc.tuple(
      fc.double({ min: -12_000, max: 12_000, noNaN: true }),
      fc.double({ min: -12_000, max: 12_000, noNaN: true }),
    );
    fc.assert(
      fc.property(
        fc.array(przeszkoda, { minLength: 1, maxLength: 10 }),
        punkt,
        fc.array(ruch, { minLength: 1, maxLength: 8 }),
        fc.constantFrom(R, 120, 400),
        (lista, start, ruchy, r) => {
          const i = indeksPrzeszkod(lista);
          fc.pre(wolneLiniowo(lista, start, r));
          let p: Punkt = start;
          for (const m of ruchy) {
            const tor = torKola(i, p, m, r);
            expect(tor[0]).toEqual(p);
            for (let k = 1; k < tor.length; k++) {
              const a = tor[k - 1] as Punkt;
              const b = tor[k] as Punkt;
              expect(wolneLiniowo(lista, b, r)).toBe(true);
              for (const o of lista) expect(torDotyka(a, b, o)).toBe(false);
            }
            const koniec = przesunKolo(i, p, m, r);
            expect(koniec).toEqual(tor[tor.length - 1]);
            p = koniec;
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('liczba sprawdzonych przeszkód ograniczona sąsiednimi komórkami (2000 przeszkód)', () => {
    // Siatka 50 × 40 kół co 2000 mm; korytarz x = 500 jest wolny dla r = 250.
    const lista: Przeszkoda[] = [];
    for (let ix = 0; ix < 50; ix++) {
      for (let iy = 0; iy < 40; iy++) lista.push(kolo([ix * 2000, iy * 2000], 200));
    }
    expect(lista).toHaveLength(2000);
    const i = indeksPrzeszkod(lista);
    const k = i.komorka;
    let p: Punkt = [500, 100];
    for (let krok = 0; krok < 700; krok++) {
      const licznik: LicznikSprawdzen = { zapytania: 0, sprawdzone: 0 };
      const q = przesunKolo(i, p, [0, MAKS_PODKROK], R, licznik);
      expect(licznik.zapytania).toBe(1);
      // Przeszkody z komórki pozycji i ośmiu sąsiednich.
      const cx = Math.floor(p[0] / k);
      const cy = Math.floor(p[1] / k);
      const zSasiednich = i.obwiednie.filter(
        (ob) =>
          ob.min[0] < (cx + 2) * k &&
          ob.max[0] >= (cx - 1) * k &&
          ob.min[1] < (cy + 2) * k &&
          ob.max[1] >= (cy - 1) * k,
      ).length;
      expect(licznik.sprawdzone).toBeLessThanOrEqual(zSasiednich);
      expect(licznik.sprawdzone).toBeLessThanOrEqual(6);
      p = q;
    }
    expect(p[1]).toBeCloseTo(100 + 700 * MAKS_PODKROK, 6);
    const licznik: LicznikSprawdzen = { zapytania: 0, sprawdzone: 0 };
    przesunKolo(i, [500, 100], [0, 10_000], R, licznik);
    expect(licznik.zapytania).toBe(100);
    expect(licznik.sprawdzone).toBeLessThan(400);
    expect(czyWolne(i, [500, 100], R, licznik)).toBe(true);
    expect(licznik.zapytania).toBe(101);
  });
});
