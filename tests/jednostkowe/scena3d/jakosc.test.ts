import { describe, expect, it } from 'vitest';
import { KATEGORIA, type TypObiektu } from '@/projekt/obiekty';
import {
  dprPoziomu,
  nastepnyPoziom,
  POZIOMY_JAKOSCI,
  rzucaCien,
  type StatystykiAdaptacji,
} from '@/scena3d/jakosc';

const TYPY = Object.keys(KATEGORIA) as TypObiektu[];
const st = (probki: number, p95Dol: number | null, p95Gora = p95Dol): StatystykiAdaptacji => ({
  probki,
  p95Dol,
  p95Gora,
});

describe('poziomy jakości', () => {
  it('tabela z ADR-025', () => {
    expect(POZIOMY_JAKOSCI.map((p) => [p.dprMaks, p.rozmiarCieni])).toEqual([
      [2, 2048],
      [1.5, 1024],
      [1.25, 1024],
      [1, 512],
      [1, null],
    ]);
  });
  it('DPR = min(maks. poziomu, urządzenia)', () => {
    expect(dprPoziomu(0, 2.75)).toBe(2);
    expect(dprPoziomu(1, 2.75)).toBe(1.5);
    expect(dprPoziomu(3, 2.75)).toBe(1);
    expect(dprPoziomu(0, 1)).toBe(1);
  });
  it('cień: poziom 0 wszystkie, 1–3 budynki i zadaszenia, 4 nikt', () => {
    expect(TYPY.filter((t) => rzucaCien(t, 0))).toEqual(TYPY);
    const budynki = TYPY.filter((t) => ['budynek', 'zadaszenie'].includes(KATEGORIA[t]));
    for (const p of [1, 2, 3]) expect(TYPY.filter((t) => rzucaCien(t, p))).toEqual(budynki);
    expect(budynki).toHaveLength(5);
    expect(TYPY.some((t) => rzucaCien(t, 4))).toBe(false);
  });
});

describe('nastepnyPoziom', () => {
  const baza = { poziom: 1, start: 1, odOstatniejZmianyMs: 3000 };
  it('w dół przy wolnych klatkach (po progach próbek i czasu)', () => {
    expect(nastepnyPoziom({ ...baza, statystyki: st(30, 40) })).toBe(2);
    expect(nastepnyPoziom({ ...baza, statystyki: st(29, 40) })).toBe(1);
    expect(nastepnyPoziom({ ...baza, statystyki: st(30, 33.3) })).toBe(1);
    expect(nastepnyPoziom({ ...baza, odOstatniejZmianyMs: 1999, statystyki: st(100, 40) })).toBe(1);
  });
  it('nie schodzi poniżej poziomu 4', () => {
    expect(nastepnyPoziom({ ...baza, poziom: 4, statystyki: st(100, 80) })).toBe(4);
  });
  it('w górę tylko poniżej startu, po 180 próbkach i 5 s', () => {
    const b = { poziom: 3, start: 1, odOstatniejZmianyMs: 5000 };
    expect(nastepnyPoziom({ ...b, statystyki: st(180, 16) })).toBe(2);
    expect(nastepnyPoziom({ ...b, statystyki: st(179, 16) })).toBe(3);
    expect(nastepnyPoziom({ ...b, statystyki: st(180, 20) })).toBe(3);
    expect(nastepnyPoziom({ ...b, odOstatniejZmianyMs: 4999, statystyki: st(180, 16) })).toBe(3);
    expect(nastepnyPoziom({ ...b, poziom: 1, statystyki: st(500, 10) })).toBe(1);
  });
  it('bez próbek poziom stoi', () => {
    expect(nastepnyPoziom({ ...baza, statystyki: st(0, null) })).toBe(1);
  });
});
