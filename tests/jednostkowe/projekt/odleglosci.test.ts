import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  najblizszePunktyOdcinkow,
  odlegloscOdcinkow,
  odlegloscPunktow,
  type Punkt,
} from '@/geometria/odcinki';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import { odlegloscOdBoku, operacjaOdlegloscOdBoku } from '@/projekt/odleglosci';
import { zastosuj } from '@/projekt/operacje';
import type { Obiekt, Projekt } from '@/projekt/schemat';

const demo = projektDemo();
const dom = demo.objects[0] as Obiekt;
const granica = demo.site.boundary;
const CZAS = new Date('2026-10-28T12:00:00.000Z');

function po(p: Projekt, o: Obiekt, bok: number, mm: number): Projekt {
  const op = operacjaOdlegloscOdBoku(o, p.site.boundary, bok, mm);
  if (!op.ok || !op.wartosc) throw new Error(op.ok ? 'brak operacji' : op.blad);
  const w = zastosuj(p, op.wartosc, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc.projekt;
}

describe('odległość obiektu od boku granicy', () => {
  it('dom demo: od S 12,00 m, od E 5,40 m, od N 26,10 m, od W 5,40 m', () => {
    expect([0, 1, 2, 3].map((b) => odlegloscOdBoku(dom, granica, b)?.odleglosc)).toEqual([
      12_000, 5400, 26_100, 5400,
    ]);
    expect(odlegloscOdBoku(dom, granica, 0)).toMatchObject({ naBoku: [5400, 0] });
    expect(odlegloscOdBoku(dom, granica, 9)).toBeNull();
  });

  it('kryterium E2-06 (dane): dom na 4,00 m od granicy S → pos y = 4000 mm, odległość 4000', () => {
    const p = po(demo, dom, 0, 4000);
    const d = p.objects[0] as Obiekt;
    expect(d.type === 'house' && d.pos).toEqual([5400, 4000]);
    expect(odlegloscOdBoku(d, granica, 0)?.odleglosc).toBe(4000);
    // Od granicy W: przesunięcie w prawo (w głąb działki).
    const w = po(demo, dom, 3, 4000).objects[0] as Obiekt;
    expect(w.type === 'house' && w.pos).toEqual([4000, 12_000]);
    // Od granicy N: dom 10 m, granica 48,10 m → y = 48 100 − 4000 − 10 000.
    const n = po(demo, dom, 2, 4000).objects[0] as Obiekt;
    expect(n.type === 'house' && n.pos).toEqual([5400, 34_100]);
  });

  it('ta sama odległość — brak operacji; ujemna — błąd', () => {
    expect(operacjaOdlegloscOdBoku(dom, granica, 0, 12_000)).toEqual({ ok: true, wartosc: null });
    expect(operacjaOdlegloscOdBoku(dom, granica, 0, -1).ok).toBe(false);
  });

  it('studnia: od krawędzi koła (środek − promień); ogrodzenie — od linii', () => {
    const s = obiektDomyslny('well', 's', [2000, 3000]); // środek (2500, 3500), r = 500
    expect(odlegloscOdBoku(s, granica, 0)?.odleglosc).toBe(3000);
    const op = operacjaOdlegloscOdBoku(s, granica, 3, 1500);
    expect(op.ok && op.wartosc).toEqual({ type: 'move', id: 's', to: [1500, 3000] });
    const p = { ...obiektDomyslny('fence', 'p', [1000, 1000]) };
    const opP = operacjaOdlegloscOdBoku(p, granica, 0, 500);
    expect(opP.ok && opP.wartosc).toEqual({
      type: 'setFencePath',
      id: 'p',
      points: [
        [1000, 500],
        [11_000, 500],
      ],
    });
  });

  it('działka zgodna z ruchem wskazówek zegara i bok ukośny: przesunięcie w głąb, ±0,5 mm', () => {
    const zgodnie: [number, number][] = [
      [0, 0],
      [0, 30_000],
      [20_000, 40_000],
      [20_000, 0],
    ];
    // Bok 1: od (0, 30 000) do (20 000, 40 000) — ukośny.
    // Garaż naprzeciw środka boku (rzut na prostą boku mieści się w odcinku).
    const g = obiektDomyslny('garage', 'g', [12_000, 20_000]);
    const op = operacjaOdlegloscOdBoku(g, zgodnie, 1, 3000);
    if (!op.ok || !op.wartosc || op.wartosc.type !== 'move') throw new Error('brak move');
    const nowy = { ...g, pos: op.wartosc.to };
    expect(
      Math.abs((odlegloscOdBoku(nowy, zgodnie, 1)?.odleglosc ?? 0) - 3000),
    ).toBeLessThanOrEqual(0.5);
    // Bok 0 (x = 0) w obiegu zgodnym: w głąb to +x.
    const op0 = operacjaOdlegloscOdBoku(g, zgodnie, 0, 1000);
    expect(op0.ok && op0.wartosc).toEqual({ type: 'move', id: 'g', to: [1000, 20_000] });
  });
});

describe('najblizszePunktyOdcinkow', () => {
  it('przecinające się — punkt przecięcia; równoległe — najbliższe końce', () => {
    expect(najblizszePunktyOdcinkow([0, 0], [10, 10], [0, 10], [10, 0])).toEqual([
      [5, 5],
      [5, 5],
    ]);
    expect(najblizszePunktyOdcinkow([0, 0], [10, 0], [12, 3], [20, 3])).toEqual([
      [10, 0],
      [12, 3],
    ]);
  });

  it('własność: odległość punktów = odlegloscOdcinkow, punkty leżą na odcinkach', () => {
    const p = fc.tuple(fc.integer({ min: -100, max: 100 }), fc.integer({ min: -100, max: 100 }));
    fc.assert(
      fc.property(p, p, p, p, (a, b, c, d) => {
        const [x, y] = najblizszePunktyOdcinkow(a, b, c, d);
        expect(odlegloscPunktow(x, y)).toBeCloseTo(odlegloscOdcinkow(a, b, c, d), 9);
        const naOdcinku = (q: Punkt, u: Punkt, v: Punkt) =>
          Math.abs(odlegloscPunktow(u, q) + odlegloscPunktow(q, v) - odlegloscPunktow(u, v)) < 1e-6;
        expect(naOdcinku(x, a, b) && naOdcinku(y, c, d)).toBe(true);
      }),
    );
  });
});
