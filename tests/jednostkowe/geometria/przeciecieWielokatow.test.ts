import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { przecieciaWielokatow } from '@/geometria/obszary';
import { pole, polozeniePunktu, type Wielokat } from '@/geometria/wielokat';

const L: Wielokat = [
  [0, 0],
  [12000, 0],
  [12000, 5000],
  [6000, 5000],
  [6000, 9000],
  [0, 9000],
];

const prostokat = (x: number, y: number, w: number, h: number): Wielokat => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

const calkowite = (czesci: readonly Wielokat[]) =>
  czesci.every((w) => w.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y)));

const obwod = (w: Wielokat) =>
  w.reduce((s, p, i) => {
    const q = w[(i + 1) % w.length] as Punkt;
    return s + Math.hypot(q[0] - p[0], q[1] - p[1]);
  }, 0);

const sumaPol = (czesci: readonly Wielokat[]) => czesci.reduce((s, w) => s + pole(w), 0);

/** Bez nacięć: część ma ≥ 3 różne wierzchołki, dodatnie pole i żaden wierzchołek się nie powtarza. */
function czyste(czesci: readonly Wielokat[]): boolean {
  return czesci.every((w) => {
    const klucze = new Set(w.map(([x, y]) => `${x},${y}`));
    return w.length >= 3 && klucze.size === w.length && pole(w) > 0;
  });
}

/** Odległość punktu od wielokąta (0, gdy w środku albo na krawędzi). */
function odleglosc(p: Punkt, w: Wielokat): number {
  if (polozeniePunktu(p, w) !== 'na-zewnatrz') return 0;
  let min = Infinity;
  w.forEach((a, i) => {
    const b = w[(i + 1) % w.length] as Punkt;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(
      0,
      Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)),
    );
    min = Math.min(min, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t));
  });
  return min;
}

describe('przecieciaWielokatow', () => {
  it('prostokąt na narożu wcięcia L daje jedną część w kształcie L', () => {
    const wynik = przecieciaWielokatow(L, prostokat(4000, 3000, 4000, 4000));
    expect(wynik).toHaveLength(1);
    // [4000..8000]×[3000..5000] i [4000..6000]×[5000..7000]
    expect(sumaPol(wynik)).toBe(4000 * 2000 + 2000 * 2000);
    expect(czyste(wynik)).toBe(true);
  });

  it('pas przecinający oba ramiona L przez wcięcie (bez naroża) daje dwie części', () => {
    const wynik = przecieciaWielokatow(L, [
      [11000, 3000],
      [11000, 4000],
      [5000, 8000],
      [5000, 7000],
    ]);
    expect(wynik).toHaveLength(2);
    expect(calkowite(wynik)).toBe(true);
    expect(czyste(wynik)).toBe(true);
  });

  it('obieg wejścia nie ma znaczenia', () => {
    const b = prostokat(-1000, -1000, 3000, 2000);
    const wynik = przecieciaWielokatow([...L].reverse(), [...b].reverse());
    expect(sumaPol(wynik)).toBe(2000 * 1000);
    expect(sumaPol(przecieciaWielokatow(L, b))).toBe(2000 * 1000);
  });

  it('styk po krawędzi albo w punkcie i rozłączne wielokąty → brak części', () => {
    expect(przecieciaWielokatow(L, prostokat(12000, 0, 1000, 1000))).toEqual([]);
    expect(przecieciaWielokatow(L, prostokat(12000, 5000, 1000, 1000))).toEqual([]);
    expect(przecieciaWielokatow(L, prostokat(7000, 6000, 1000, 1000))).toEqual([]);
  });

  it('wielokąt w całości wewnątrz drugiego → on sam', () => {
    const b = prostokat(1000, 1000, 2000, 2000);
    const wynik = przecieciaWielokatow(L, b);
    expect(wynik).toHaveLength(1);
    expect(pole(wynik[0] as Wielokat)).toBe(pole(b));
  });

  it('współrzędne ułamkowe są zaokrąglane do mm', () => {
    const wynik = przecieciaWielokatow(L, prostokat(999.6, 999.6, 2000, 2000));
    expect(calkowite(wynik)).toBe(true);
    expect(sumaPol(wynik)).toBe(2000 * 2000);
  });

  it('właściwość (prostokąty): pole = iloczyn nakładania, wynik ⊆ obu, mm całkowite, bez nacięć', () => {
    const liczba = fc.integer({ min: -5000, max: 5000 });
    const bok = fc.integer({ min: 1, max: 6000 });
    fc.assert(
      fc.property(
        liczba,
        liczba,
        bok,
        bok,
        liczba,
        liczba,
        bok,
        bok,
        (ax, ay, aw, ah, bx, by, bw, bh) => {
          const a = prostokat(ax, ay, aw, ah);
          const b = prostokat(bx, by, bw, bh);
          const wynik = przecieciaWielokatow(a, b);
          const nx = Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx));
          const ny = Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
          expect(sumaPol(wynik)).toBe(nx * ny);
          expect(wynik).toHaveLength(nx * ny > 0 ? 1 : 0);
          expect(calkowite(wynik)).toBe(true);
          expect(czyste(wynik)).toBe(true);
          for (const p of wynik.flat()) {
            expect(polozeniePunktu(p, a)).not.toBe('na-zewnatrz');
            expect(polozeniePunktu(p, b)).not.toBe('na-zewnatrz');
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('właściwość (trójkąty z L): przecięcie ⊆ obu (±1 mm), pole ≤ min pól, mm całkowite, bez nacięć', () => {
    const liczba = fc.integer({ min: -3000, max: 15000 });
    const punkt = fc.tuple(liczba, liczba);
    const trojkat = fc
      .tuple(punkt, punkt, punkt)
      .filter((t) => pole(t) >= 1000)
      .map((t): Wielokat => t);
    fc.assert(
      fc.property(trojkat, (b) => {
        const wynik = przecieciaWielokatow(L, b);
        // Zaokrąglenie punktów przecięcia do mm (≤ 0,5 mm na współrzędną): pas ≤ 1 mm wzdłuż obwodu.
        expect(sumaPol(wynik)).toBeLessThanOrEqual(Math.min(pole(L), pole(b)) + obwod(b));
        expect(calkowite(wynik)).toBe(true);
        expect(czyste(wynik)).toBe(true);
        for (const p of wynik.flat()) {
          expect(odleglosc(p, L)).toBeLessThanOrEqual(1);
          expect(odleglosc(p, b)).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 200 },
    );
  });
});
