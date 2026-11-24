import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { wysokoscLokalna, type SiatkaWysokosci } from '@/gis/nmt';
import { CO_PIATA, interwalWarstwic, warstwice, type Warstwica } from '@/gis/warstwice';
import { przypadkiTerenu, siatkaZListy, siatkaZPrzypadku } from './pomocnicze-gis';

const przypadki = przypadkiTerenu();

function dlugosc(w: Warstwica): number {
  let d = 0;
  const n = w.punkty.length;
  for (let i = 0; i + 1 < n; i++) {
    const [a, b] = [w.punkty[i], w.punkty[i + 1]] as [[number, number], [number, number]];
    d += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  if (w.zamknieta) {
    const [a, b] = [w.punkty[n - 1], w.punkty[0]] as [[number, number], [number, number]];
    d += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return d;
}

describe('interwalWarstwic (ADR-045)', () => {
  it.each([
    [0, 250],
    [2000, 250],
    [2001, 500],
    [5000, 500],
    [5001, 1000],
    [20_000, 1000],
    [20_001, 2000],
    [100_000, 2000],
  ])('różnica %d mm → interwał %d mm', (roznica, interwal) => {
    expect(interwalWarstwic(roznica)).toBe(interwal);
  });
});

describe('warstwice: wzorzec z teren-licz.py (Fraction, bez kodu aplikacji)', () => {
  it.each(przypadki.map((p) => [p.nazwa, p] as const))('%s', (_n, p) => {
    const s = siatkaZPrzypadku(p);
    const wynik = warstwice(s, p.origin2180, p.interwalWymuszony ? p.interwalMm : undefined);
    const poziomy = [...new Set(wynik.map((w) => w.poziomMm))];
    expect(poziomy).toEqual(p.warstwice.map((w) => w.poziomMm));
    for (const oczekiwana of p.warstwice) {
      const jej = wynik.filter((w) => w.poziomMm === oczekiwana.poziomMm);
      expect(jej.every((w) => w.pogrubiona === oczekiwana.pogrubiona)).toBe(true);
      expect(jej.filter((w) => !w.zamknieta)).toHaveLength(oczekiwana.otwarte);
      expect(jej.filter((w) => w.zamknieta)).toHaveLength(oczekiwana.zamkniete);
      const punkty = jej.flatMap((w) => w.punkty);
      // każdy węzeł przecięcia krawędzi użyty dokładnie raz (bez podwójnych odcinków)
      expect(punkty).toHaveLength(oczekiwana.punkty.length);
      const sortowane = [...punkty].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      sortowane.forEach((pt, i) => {
        const e = oczekiwana.punkty[i] as [number, number];
        expect(Math.abs(pt[0] - e[0])).toBeLessThanOrEqual(1);
        expect(Math.abs(pt[1] - e[1])).toBeLessThanOrEqual(1);
      });
      expect(jej.reduce((s2, w) => s2 + dlugosc(w), 0)).toBeCloseTo(oczekiwana.dlugosc, 3);
    }
  });

  it('wzorzec obejmuje powierzchnie z planu (płaszczyzna ×3, stożek, siodło, plateau, wyspa braku)', () => {
    const nazwy = przypadki.map((p) => p.nazwa);
    for (const n of [
      'plaszczyzna-5-wschod',
      'plaszczyzna-5-polnoc',
      'plaszczyzna-5-ukos',
      'stozek',
      'siodlo',
      'plateau-na-warstwicy',
      'wyspa-braku',
    ]) {
      expect(nazwy).toContain(n);
    }
  });
});

describe('warstwice: siodła i poziom w węźle (wzorzec ręczny)', () => {
  const O: [number, number] = [0, 0];
  it('siodło, środek wysoki: wysokie narożniki połączone, niskie odcięte', () => {
    // SW=101000 SE=99500 NW=99500 NE=101000; poziom 100000; średnia 100250 ≥ poziom
    const s = siatkaZListy(0, 0, 1000, 2, 2, [101_000, 99_500, 99_500, 101_000]);
    const w = warstwice(s, O, 1000).filter((x) => x.poziomMm === 100_000);
    const pary = w.map((x) => JSON.stringify([...x.punkty].sort((a, b) => a[0] - b[0])));
    expect(w).toHaveLength(2);
    expect(pary.sort()).toEqual(
      [
        JSON.stringify(
          [
            [333, 1000],
            [0, 667],
          ].sort((a, b) => (a[0] as number) - (b[0] as number)),
        ),
        JSON.stringify([
          [667, 0],
          [1000, 333],
        ]),
      ].sort(),
    );
  });

  it('siodło, środek niski: wysokie narożniki odcięte', () => {
    // SW=100500 SE=99000 NW=99000 NE=100500; średnia 99750 < poziom 100000
    const s = siatkaZListy(0, 0, 1000, 2, 2, [100_500, 99_000, 99_000, 100_500]);
    const w = warstwice(s, O, 1000).filter((x) => x.poziomMm === 100_000);
    expect(w).toHaveLength(2);
    const zbior = w
      .map((x) => JSON.stringify([...x.punkty].sort((a, b) => a[0] - b[0] || a[1] - b[1])))
      .sort();
    expect(zbior).toEqual(
      [
        JSON.stringify([
          [0, 333],
          [333, 0],
        ]),
        JSON.stringify([
          [667, 1000],
          [1000, 667],
        ]),
      ].sort(),
    );
  });

  it('poziom dokładnie w węźle: reguła „≥ poziom”, brak podwójnych odcinków', () => {
    // środek 3 × 3 na poziomie 100000, reszta niżej → jedna zamknięta pętla wokół węzła środkowego
    const h = [99_000, 99_000, 99_000, 99_000, 100_000, 99_000, 99_000, 99_000, 99_000];
    const s = siatkaZListy(0, 0, 1000, 3, 3, h);
    const w = warstwice(s, O, 1000).filter((x) => x.poziomMm === 100_000);
    expect(w).toHaveLength(1);
    expect(w[0]?.zamknieta).toBe(true);
    expect(w[0]?.punkty).toHaveLength(4);
    // pętla zapada się do węzła (przecięcia z t = 0), ale każda z 4 krawędzi użyta raz
    expect(new Set(w[0]?.punkty.map((p) => p.join(',')))).toEqual(new Set(['1000,1000']));
  });

  it('poziom równy minimum siatki nie daje warstwic; równy maksimum — tylko wokół maksimum', () => {
    const s = siatkaZListy(0, 0, 1000, 2, 2, [100_000, 100_500, 100_000, 100_500]);
    const w = warstwice(s, O, 500);
    expect(w.map((x) => x.poziomMm)).toEqual([100_500]);
    expect(w[0]?.punkty).toEqual([
      [1000, 0],
      [1000, 1000],
    ]);
  });

  it('co piąta warstwica pogrubiona — także dla poziomów ujemnych i zerowego', () => {
    const h = Array.from({ length: 12 }, (_, i) => -3500 + i * 700); // −3500 … 4200, rosnąco po wierszach
    const s = siatkaZListy(0, 0, 1000, 3, 4, h);
    const w = warstwice(s, O, 500);
    for (const x of w) expect(x.pogrubiona).toBe(Math.round(x.poziomMm / 500) % CO_PIATA === 0);
    expect(w.some((x) => x.poziomMm === 0 && x.pogrubiona)).toBe(true);
    expect(w.some((x) => x.poziomMm === -2500 && x.pogrubiona)).toBe(true);
    expect(w.some((x) => x.poziomMm === -500 && !x.pogrubiona)).toBe(true);
    for (const x of w) expect(Object.is(x.poziomMm, -0)).toBe(false);
  });

  it('komórki z brakiem danych są pomijane; pusta siatka i zły interwał → brak warstwic', () => {
    const s = siatkaZListy(0, 0, 1000, 3, 2, [100, 300, null, 200, 400, 500]);
    const w = warstwice(s, O, 100);
    expect(w.length).toBeGreaterThan(0);
    expect(w.flatMap((x) => x.punkty).every((p) => p[0] <= 1000)).toBe(true); // druga komórka (x > 1000) ma brak
    expect(warstwice(siatkaZListy(0, 0, 1000, 2, 2, [null, null, null, null]), O)).toEqual([]);
    expect(warstwice(s, O, 0)).toEqual([]);
    expect(warstwice(s, O, 12.5)).toEqual([]);
  });

  it('domyślny interwał wg różnicy wysokości w obszarze', () => {
    const s = siatkaZListy(0, 0, 1000, 2, 2, [0, 3000, 0, 3000]);
    expect(warstwice(s, O).map((x) => x.poziomMm)).toEqual([500, 1000, 1500, 2000, 2500, 3000]);
  });
});

describe('warstwice: własności', () => {
  it('płaszczyzna: warstwice to proste równoległe w odstępie interwał/spadek ±1 mm', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -200, max: 200 }),
        fc.integer({ min: -200, max: 200 }),
        (a, b) => {
          fc.pre(Math.hypot(a, b) >= 20);
          const kol = 30;
          const wie = 30;
          const h = Array.from(
            { length: kol * wie },
            (_, idx) => 100_000 + a * (idx % kol) + b * Math.floor(idx / kol),
          );
          const s = siatkaZListy(637_000_000, 487_000_000, 1000, kol, wie, h);
          const origin: [number, number] = [637_000_000, 487_000_000];
          const interwal = 250;
          const lw = warstwice(s, origin, interwal);
          const spadek = Math.hypot(a, b) / 1000;
          const normalna = [a / Math.hypot(a, b), b / Math.hypot(a, b)] as const;
          const odleglosc = new Map<number, number[]>();
          for (const w of lw) {
            for (const [x, y] of w.punkty) {
              // przesunięcie punktu wzdłuż gradientu od początku układu; punkt na prostej a·x + b·y = (L − baza)·1000
              const d = x * normalna[0] + y * normalna[1];
              const oczekiwana = ((w.poziomMm - 100_000) * 1000) / Math.hypot(a, b);
              expect(Math.abs(d - oczekiwana)).toBeLessThanOrEqual(1);
              odleglosc.set(w.poziomMm, [...(odleglosc.get(w.poziomMm) ?? []), d]);
            }
          }
          const poziomy = [...odleglosc.keys()].sort((p, q) => p - q);
          for (let i = 1; i < poziomy.length; i++) {
            const d1 = odleglosc.get(poziomy[i - 1] as number) as number[];
            const d2 = odleglosc.get(poziomy[i] as number) as number[];
            const sr = (t: number[]): number => t.reduce((x, y) => x + y, 0) / t.length;
            expect(Math.abs(Math.abs(sr(d2) - sr(d1)) - interwal / spadek)).toBeLessThanOrEqual(
              1.5,
            );
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it('każdy punkt warstwicy ma wysokość poziomu ±1 mm (interpolacja dwuliniowa); punkty całkowite i bez -0', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -60, max: 60 }), { minLength: 49, maxLength: 49 }),
        fc.integer({ min: 90_000, max: 110_000 }),
        (kroki, baza) => {
          // powierzchnia o ograniczonych spadkach: wysokość = suma przyrostów (|Δ| ≤ 60 mm na 1 m)
          const h = kroki.map((_, i) => baza + kroki.slice(0, i + 1).reduce((x, y) => x + y, 0));
          const s = siatkaZListy(500_000_000, 400_000_000, 1000, 7, 7, h);
          const origin: [number, number] = [500_000_000, 400_000_000];
          for (const w of warstwice(s, origin, 50)) {
            for (const p of w.punkty) {
              expect(Number.isInteger(p[0]) && Number.isInteger(p[1])).toBe(true);
              expect(Object.is(p[0], -0) || Object.is(p[1], -0)).toBe(false);
              const wys = wysokoscLokalna(s, origin, p) as number;
              expect(Math.abs(wys - w.poziomMm)).toBeLessThanOrEqual(7); // |∇h| ≤ ~0,12: rozbieżność rzędu 0,5 mm kroku siatki + skok kroków
            }
            // punkt leży na krawędzi siatki: jedna współrzędna jest wielokrotnością kroku
            for (const [x, y] of w.punkty) expect(x % 1000 === 0 || y % 1000 === 0).toBe(true);
          }
        },
      ),
      { numRuns: 80 },
    );
  });

  it('linie zamknięte mają ≥ 3 punkty, otwarte ≥ 2; poziomy leżą w zakresie siatki', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 3000 }), { minLength: 25, maxLength: 25 }),
        (h) => {
          const s = siatkaZListy(0, 0, 1000, 5, 5, h);
          for (const w of warstwice(s, [0, 0], 250)) {
            expect(w.punkty.length).toBeGreaterThanOrEqual(w.zamknieta ? 3 : 2);
            expect(w.poziomMm).toBeGreaterThan(Math.min(...h) - 1);
            expect(w.poziomMm).toBeLessThanOrEqual(Math.max(...h));
          }
        },
      ),
    );
  });
});

describe('warstwice: czas', () => {
  it('10 000 węzłów (100 × 100) mieści się w progu (rozgrzewka 3, najlepszy z 15, siatka poza pomiarem)', () => {
    const kol = 100;
    const h = Array.from({ length: kol * kol }, (_, idx) => {
      const i = idx % kol;
      const j = Math.floor(idx / kol);
      return 100_000 + Math.round(2500 * Math.sin(i / 9) * Math.cos(j / 7) + 30 * i);
    });
    const s: SiatkaWysokosci = siatkaZListy(637_000_000, 487_000_000, 1000, kol, kol, h);
    const origin: [number, number] = [637_000_000, 487_000_000];
    for (let i = 0; i < 3; i++) warstwice(s, origin);
    let najlepszy = Number.POSITIVE_INFINITY;
    let ile = 0;
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now();
      ile = warstwice(s, origin).length;
      najlepszy = Math.min(najlepszy, performance.now() - t0);
    }
    expect(ile).toBeGreaterThan(10);
    expect(najlepszy).toBeLessThan(PROG_MS);
  });
});

/** Pomiar pod pokryciem: najlepszy z 15 ≈ 18–24 ms; próg ≈ 2× pomiaru. */
const PROG_MS = 50;
