import { describe, expect, it } from 'vitest';
import { bledyDachu } from '@/projekt/dach';
import { projektDemo } from '@/projekt/demo';
import { parterDomu } from '@/projekt/domyslne';
import { bledyObrysu, obrysL, prostokatKanoniczny } from '@/projekt/obrys';
import { zastosuj } from '@/projekt/operacje';
import type { Dom, Projekt } from '@/projekt/schemat';

// Poprawki po recenzji E2-11 (ADR-020).

const CZAS = new Date('2026-10-29T12:00:00.000Z');

function ok(projekt: Projekt, op: unknown): Projekt {
  const w = zastosuj(projekt, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc.projekt;
}

/** Demo z dachem płaskim (dwuspadowy nie przyjmuje obrysu „L”). */
function demoPlaski(): Projekt {
  return ok(projektDemo(), {
    type: 'setRoof',
    id: 'dom-1',
    roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
  });
}

function dom(p: Projekt, id = 'dom-1'): Dom {
  const d = p.objects.find((o) => o.id === id);
  if (d?.type !== 'house') throw new Error(`brak domu ${id}`);
  return d;
}

/** Projekt demo, w którym dom-1 ma `outline` równy prostokątowi kanonicznemu `size`. */
function demoZKanonicznymObrysem(): Projekt {
  const p = projektDemo();
  const d = dom(p);
  d.outline = prostokatKanoniczny(d.size);
  return p;
}

describe('resize budynku z obrysem (ADR-020)', () => {
  it('obrys kanoniczny = prostokąt: resize działa i usuwa outline', () => {
    const p = ok(demoZKanonicznymObrysem(), { type: 'resize', id: 'dom-1', size: [12_000, 9000] });
    expect(dom(p).size).toEqual([12_000, 9000]);
    expect(dom(p).outline).toBeUndefined();
  });

  it('obrys „L” — resize odrzucony', () => {
    let p = demoPlaski();
    const [w, d] = dom(p).size;
    p = ok(p, { type: 'setOutline', id: 'dom-1', outline: obrysL(w, d, 3000, 3000) });
    const wynik = zastosuj(p, { type: 'resize', id: 'dom-1', size: [12_000, 9000] }, CZAS);
    expect(wynik.ok).toBe(false);
    if (!wynik.ok) {
      expect(wynik.blad.kod).toBe('niepoprawna-operacja');
      expect(wynik.blad.komunikaty[0]).toMatch(/ma obrys wielokątny/);
    }
  });

  it('setOutline z prostokątem kanonicznym zapisuje brak outline', () => {
    let p = demoPlaski();
    const [w, d] = dom(p).size;
    p = ok(p, { type: 'setOutline', id: 'dom-1', outline: obrysL(w, d, 3000, 3000) });
    expect(dom(p).outline).toBeDefined();
    p = ok(p, { type: 'setOutline', id: 'dom-1', outline: prostokatKanoniczny([w, d]) });
    expect(dom(p).outline).toBeUndefined();
    expect(dom(p).size).toEqual([w, d]);
  });
});

describe('komunikat obiegu obrysu', () => {
  it('obieg zgodny z ruchem zegara — komunikat mówi, jaki jest i jaki ma być', () => {
    const cw = [...prostokatKanoniczny([5000, 4000])].reverse();
    expect(bledyObrysu(cw, [5000, 4000])).toEqual([
      'Obrys budynku: wierzchołki muszą być w kolejności przeciwnej do ruchu wskazówek zegara (są zgodnie z nim)',
    ]);
  });
});

describe('okap a wcięcie obrysu — granica 2 × okap', () => {
  /** „U” 12 × 8 m z wcięciem o szerokości `szer` (od x = 4000) i głębokości 4 m. */
  function domU(szer: number, overhang: number): Dom {
    const x1 = 4000 + szer;
    return {
      id: 'u',
      type: 'house',
      pos: [0, 0],
      rot: 0,
      size: [x1 + 4000, 8000],
      outline: [
        [0, 0],
        [x1 + 4000, 0],
        [x1 + 4000, 8000],
        [x1, 8000],
        [x1, 4000],
        [4000, 4000],
        [4000, 8000],
        [0, 8000],
      ],
      height: 3000,
      roof: { type: 'flat', pitch: 0, overhang, windows: [] },
      walls: [],
      wallThickness: 400,
      floors: [parterDomu('u', 3000)],
    };
  }

  it('wcięcie dokładnie 2 × okap (1000 mm, okap 500) — błąd (zachowanie obecne)', () => {
    expect(bledyDachu(domU(1000, 500))).toEqual([
      { sciezka: ['roof', 'overhang'], komunikat: 'Okap za duży dla kształtu budynku' },
    ]);
  });

  it('wcięcie 1001 mm, okap 500 — dobrze', () => {
    expect(bledyDachu(domU(1001, 500))).toEqual([]);
  });
});
