import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { cosSin } from '@/geometria/wielokat';
import { obrysMebla, srodekMebla } from '@/projekt/meble';
import type { Dom, Mebel, Projekt } from '@/projekt/schemat';
import { przyciagnijMebel, type KontekstPrzyciagania } from '@/wnetrza/przyciaganieMebli';
import { wczytajTekst } from '@/zapis/plik';

const WZORCE = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const PARTER = 'dom-1-parter';
const PIETRO = 'dom-1-pietro';
// Dom 8000 × 6000, ściany 300: wnętrze x 300…7700, y 300…5700; ściana działowa (parter)
// x 4950…5050, y 300…2500.
let baza: Projekt;

beforeAll(() => {
  const w = wczytajTekst(readFileSync(`${WZORCE}meble-kolizje.planer.json`, 'utf8'));
  if (!w.ok) throw new Error('wzorzec się nie wczytał');
  baza = w.wartosc.projekt;
});

const M = (
  id: string,
  pos: [number, number],
  size: [number, number, number] = [600, 630, 850],
  rot = 0,
): Mebel => ({ id, catalogId: 'szafka-dolna-60', pos, rot, size });

/** Pusty dom (bez mebli) z podanymi meblami parteru. */
function projekt(meble: Mebel[] = []): Projekt {
  const p = structuredClone(baza);
  const dom = p.objects[0] as Dom;
  (dom.floors[0] as Dom['floors'][number]).furniture = meble;
  (dom.floors[1] as Dom['floors'][number]).furniture = [];
  return p;
}
const kontekst = (p: Projekt, floorId = PARTER): KontekstPrzyciagania => ({
  projekt: p,
  domId: 'dom-1',
  floorId,
});

describe('przyciągnijMebel — wzorcowe przypadki z ręcznym wynikiem', () => {
  it('szafka 100 mm od ściany południowej → tył na licu (y = 300), rot 0', () => {
    // Środek (2300; 715) → odległość tyłu od lica y = 300: 715 − 300 − 315 = 100.
    const w = przyciagnijMebel(kontekst(projekt()), M('x', [2000, 400]), 150);
    expect(w).toEqual({ pos: [2000, 300], rot: 0, do: [{ rodzaj: 'sciana' }] });
  });

  it('szafka 100 mm od ściany wschodniej → obrót tyłem do ściany (9000), tył na x = 7700', () => {
    // Środek (7285; 2315), lico x = 7700 → 7700 − 7285 − 315 = 100. Po obrocie: środek (7385; 2315),
    // narożnik = środek − u·w/2 − v·d/2 z u = (0,1), v = (−1,0) → (7385 + 315; 2315 − 300).
    const w = przyciagnijMebel(kontekst(projekt()), M('x', [6985, 2000]), 150);
    expect(w).toEqual({ pos: [7700, 2015], rot: 9000, do: [{ rodzaj: 'sciana' }] });
  });

  it('szafka przy ścianie działowej (lico wschodnie x = 5050) → rot 27000, tył na licu', () => {
    // Środek (5465; 1200): 5465 − 5050 − 315 = 100 → środek (5365; 1200); u = (0,−1), v = (1,0).
    const w = przyciagnijMebel(kontekst(projekt()), M('x', [5165, 885]), 150);
    expect(w).toEqual({
      pos: [5050, 1500],
      rot: 27000,
      do: [{ rodzaj: 'dzialowa', id: 'sciana-1' }],
    });
  });

  it('ściana pod 30°: tył na licu ±1 mm, rot = kierunek ściany (3000)', () => {
    const p = projekt();
    // Ściana działowa A(6000;13000) → B(8598;14500) w układzie działki, grubość 200,
    // lokalnie A(1000;3000), B(3598;4500) — kierunek ≈ 30,00°.
    p.objects[1] = {
      id: 'sciana-30',
      type: 'partition',
      points: [
        [6000, 13000],
        [8598, 14500],
      ],
      thickness: 200,
      height: 2600,
      doors: [],
      floor: PARTER,
    };
    // Środek 515 mm od osi po stronie normalnej n = (−0,5; 0,866): 100 mm szczeliny od lica.
    const srodek: [number, number] = [2042, 4196];
    const kandydat = M('x', [srodek[0] - 300, srodek[1] - 315]);
    const w = przyciagnijMebel(kontekst(p), kandydat, 150);
    expect(w.rot).toBe(3000);
    expect(w.do).toEqual([{ rodzaj: 'dzialowa', id: 'sciana-30' }]);
    // Odległość środka tyłu mebla od lica (oś + 100 mm) liczona niezależnie: 0 ± 1 mm.
    const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const n: [number, number] = [-sin, cos];
    const oś: [number, number] = [(1000 + 3598) / 2, (3000 + 4500) / 2];
    const mebel: Mebel = { ...kandydat, pos: w.pos, rot: w.rot };
    const [sx, sy] = srodekMebla(mebel);
    const tylX = sx - n[0] * 315;
    const tylY = sy - n[1] * 315;
    const odLica = (tylX - oś[0]) * n[0] + (tylY - oś[1]) * n[1] - 100;
    expect(Math.abs(odLica)).toBeLessThanOrEqual(1);
    // Położenie wzdłuż ściany zostaje (środek rzutowany na oś ścian ±1 mm).
    const t: [number, number] = [cos, sin];
    const wzdluz = (x: number, y: number) => (x - oś[0]) * t[0] + (y - oś[1]) * t[1];
    expect(Math.abs(wzdluz(sx, sy) - wzdluz(srodek[0], srodek[1]))).toBeLessThanOrEqual(1);
  });

  it('druga szafka dosuwa się bokiem do pierwszej (z prawej i z lewej) ±1 mm', () => {
    const p = projekt([M('a', [3000, 300])]);
    const zPrawej = przyciagnijMebel(kontekst(p), M('x', [3700, 300]), 150);
    expect(zPrawej).toEqual({
      pos: [3600, 300],
      rot: 0,
      do: [{ rodzaj: 'sciana' }, { rodzaj: 'mebel', id: 'a' }],
    });
    const zLewej = przyciagnijMebel(kontekst(p), M('x', [2300, 300]), 150);
    expect(zLewej.pos).toEqual([2400, 300]);
    expect(zLewej.do).toEqual([{ rodzaj: 'sciana' }, { rodzaj: 'mebel', id: 'a' }]);
  });

  it('bok do sąsiada bez ściany (środek pokoju): tylko przesunięcie wzdłuż szerokości', () => {
    const p = projekt([M('a', [3000, 2000])]);
    const w = przyciagnijMebel(kontekst(p), M('x', [3650, 2010]), 150);
    expect(w).toEqual({ pos: [3600, 2010], rot: 0, do: [{ rodzaj: 'mebel', id: 'a' }] });
  });

  it('narożnik: ściana tylna i boczna', () => {
    const w = przyciagnijMebel(kontekst(projekt()), M('x', [380, 300]), 150);
    expect(w).toEqual({
      pos: [300, 300],
      rot: 0,
      do: [{ rodzaj: 'sciana' }, { rodzaj: 'sciana' }],
    });
  });

  it('poza tolerancją — bez zmian i bez celów', () => {
    const kandydat = M('x', [2000, 500]); // 200 mm od lica
    const w = przyciagnijMebel(kontekst(projekt()), kandydat, 150);
    expect(w).toEqual({ pos: [2000, 500], rot: 0, do: [] });
    const blisko = przyciagnijMebel(kontekst(projekt()), kandydat, 200);
    expect(blisko.pos).toEqual([2000, 300]);
  });

  it('nie wybiera ściany innej kondygnacji ani mebla innej kondygnacji', () => {
    const kandydat = M('x', [5165, 885]); // przy ścianie działowej parteru
    const p = projekt();
    const sasiad = M('a', [4400, 885]); // bok sąsiada przy x = 5000 (parter)
    (p.objects[0] as Dom).floors[0]?.furniture.push(sasiad);
    const naPietrze = przyciagnijMebel(kontekst(p, PIETRO), kandydat, 150);
    expect(naPietrze).toEqual({ pos: [5165, 885], rot: 0, do: [] });
    const naParterze = przyciagnijMebel(kontekst(p, PARTER), kandydat, 150);
    expect(naParterze.do.length).toBeGreaterThan(0);
  });

  it('nieznany dom, nie-dom i nieznana kondygnacja — bez zmian', () => {
    const k = M('x', [2000, 400]);
    const bez = { pos: [2000, 400], rot: 0, do: [] };
    expect(przyciagnijMebel({ ...kontekst(projekt()), domId: 'nie-ma' }, k, 150)).toEqual(bez);
    expect(przyciagnijMebel({ ...kontekst(projekt()), domId: 'sciana-1' }, k, 150)).toEqual(bez);
    expect(przyciagnijMebel(kontekst(projekt(), 'nie-ma'), k, 150)).toEqual(bez);
  });

  it('boki nierównoległe (sąsiad obrócony o 10°) nie przyciągają bokiem', () => {
    const p = projekt([M('a', [3000, 2000], [600, 630, 850], 1000)]);
    const w = przyciagnijMebel(kontekst(p), M('x', [3700, 2000]), 150);
    expect(w.do).toEqual([]);
  });

  it('sąsiad nie nachodzący zakresem wzdłuż głębokości nie przyciąga', () => {
    const p = projekt([M('a', [3000, 3500])]);
    const w = przyciagnijMebel(kontekst(p), M('x', [3700, 2000]), 150);
    expect(w.do).toEqual([]);
  });

  it('mebel z odbiciem i środek poza pokojem nie psują wyniku', () => {
    const w = przyciagnijMebel(
      kontekst(projekt()),
      { ...M('x', [2000, 400]), mirror: true } as Mebel,
      150,
    );
    expect(w.pos).toEqual([2000, 300]);
  });
});

describe('przyciągnijMebel — własności', () => {
  const rotacje = [0, 9000, 18000, 27000];
  // Mebel przy jednej ze ścian zewnętrznych, szczelina −tol…+tol, z dala od narożników i ściany działowej.
  const wejscie = fc.record({
    sciana: fc.constantFrom('S' as const, 'N' as const, 'E' as const, 'W' as const),
    szczelina: fc.integer({ min: -140, max: 140 }),
    wzdluz: fc.integer({ min: 1500, max: 3500 }),
    w: fc.integer({ min: 300, max: 1200 }),
    d: fc.integer({ min: 300, max: 800 }),
    rot: fc.constantFrom(...rotacje),
  });

  /** Środek mebla: `d/2 + szczelina` od lica, a po obrocie tyłem do ściany i tak bez znaczenia. */
  function kandydat(x: {
    sciana: 'S' | 'N' | 'E' | 'W';
    szczelina: number;
    wzdluz: number;
    w: number;
    d: number;
    rot: number;
  }): Mebel {
    const odl = x.d / 2 + x.szczelina;
    const srodki: Record<'S' | 'N' | 'E' | 'W', [number, number]> = {
      S: [x.wzdluz, 300 + odl],
      N: [x.wzdluz, 5700 - odl],
      E: [7700 - odl, x.wzdluz],
      W: [300 + odl, x.wzdluz],
    };
    const srodek = srodki[x.sciana];
    const [cos, sin] = cosSin(x.rot);
    const pos: [number, number] = [
      Math.round(srodek[0] - (cos * x.w) / 2 + (sin * x.d) / 2),
      Math.round(srodek[1] - (sin * x.w) / 2 - (cos * x.d) / 2),
    ];
    return { id: 'x', catalogId: 'szafka-dolna-60', pos, rot: x.rot, size: [x.w, x.d, 850] };
  }

  it('po przyciągnięciu mebel nie wystaje poza lico ściany i wynik jest idempotentny', () => {
    const p = projekt();
    fc.assert(
      fc.property(wejscie, (x) => {
        const k = kandydat(x);
        const a = przyciagnijMebel(kontekst(p), k, 150);
        const przyciagniety: Mebel = { ...k, pos: a.pos, rot: a.rot };
        for (const [px, py] of obrysMebla(przyciagniety)) {
          expect(px).toBeGreaterThanOrEqual(300 - 1.0001);
          expect(px).toBeLessThanOrEqual(7700 + 1.0001);
          expect(py).toBeGreaterThanOrEqual(300 - 1.0001);
          expect(py).toBeLessThanOrEqual(5700 + 1.0001);
        }
        const b = przyciagnijMebel(kontekst(p), przyciagniety, 150);
        expect(b.pos).toEqual(a.pos);
        expect(b.rot).toEqual(a.rot);
      }),
      { numRuns: 300 },
    );
  });

  it('idempotencja także przy ścianie pod 30° (±1 mm) i z sąsiadem', () => {
    const p = projekt([M('a', [3000, 300])]);
    p.objects[1] = {
      id: 'sciana-30',
      type: 'partition',
      points: [
        [6000, 13000],
        [8598, 14500],
      ],
      thickness: 200,
      height: 2600,
      doors: [],
      floor: PARTER,
    };
    fc.assert(
      fc.property(
        fc.integer({ min: 1700, max: 2300 }),
        fc.integer({ min: 4050, max: 4350 }),
        (x, y) => {
          const k = M('x', [x, y]);
          const a = przyciagnijMebel(kontekst(p), k, 150);
          const b = przyciagnijMebel(kontekst(p), { ...k, pos: a.pos, rot: a.rot }, 150);
          expect(Math.abs(b.pos[0] - a.pos[0])).toBeLessThanOrEqual(1);
          expect(Math.abs(b.pos[1] - a.pos[1])).toBeLessThanOrEqual(1);
          expect(b.rot).toBe(a.rot);
        },
      ),
      { numRuns: 200 },
    );
  });
});
