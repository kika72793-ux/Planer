import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { ProjektSchemat } from '@/projekt/schemat';
import { tekstDlugiejHistorii } from '../../wzorcowe/generujDlugaHistorie';
import { zapiszAwaryjnie, type PamiecAwaryjna } from '@/zapis/autozapis';
import {
  PROG_ROZMIARU_HISTORII,
  PROG_WPISOW_HISTORII,
  bezHistorii,
  czyProponowacCzyszczenie,
} from '@/zapis/bezHistorii';
import { serializuj, wczytajTekst } from '@/zapis/plik';

const TEKST_DLUGI = tekstDlugiejHistorii();

function wzorzec() {
  const w = wczytajTekst(TEKST_DLUGI);
  if (!w.ok) throw new Error('dluga-historia');
  return w.wartosc.projekt;
}

describe('bezHistorii (E23-06a, ADR-050 p. 4)', () => {
  it('to samo, co { ...p, history: [] }; nie zmienia wejścia', () => {
    const p = wzorzec();
    const przed = structuredClone(p);
    expect(bezHistorii(p)).toEqual({ ...p, history: [] });
    expect(p).toEqual(przed);
    expect(p.history).toHaveLength(3000);
  });

  it('wynik przechodzi schemat; wczytanie i zapis nie zmieniają treści (bajt w bajt)', () => {
    const bez = bezHistorii(wzorzec());
    expect(ProjektSchemat.safeParse(bez).success).toBe(true);
    const tekst = serializuj(bez);
    const w = wczytajTekst(tekst);
    expect(w.ok && w.wartosc.migracje).toEqual([]);
    expect(w.ok && w.wartosc.projekt).toEqual(bez);
    expect(w.ok && serializuj(w.wartosc.projekt)).toBe(tekst);
  });

  it('projekt demonstracyjny bez historii jest bez zmian', () => {
    const p = projektDemo();
    expect(bezHistorii(p)).toEqual(p);
  });

  it('wzorzec dluga-historia: 3 000 wpisów, > 2 MB tekstu, plik bez historii znacznie mniejszy', () => {
    const p = wzorzec();
    const rozmiar = serializuj(p, true).length;
    expect(rozmiar).toBeGreaterThan(PROG_ROZMIARU_HISTORII);
    expect(czyProponowacCzyszczenie(p.history.length, rozmiar)).toBe(true);
    const bez = serializuj(bezHistorii(p), true).length;
    expect(bez).toBeLessThan(20_000);
    expect(czyProponowacCzyszczenie(0, bez)).toBe(false);
  });

  it('progi propozycji: > 2 000 wpisów albo > 2 MB (granice włącznie nie proponują)', () => {
    expect(czyProponowacCzyszczenie(PROG_WPISOW_HISTORII, PROG_ROZMIARU_HISTORII)).toBe(false);
    expect(czyProponowacCzyszczenie(PROG_WPISOW_HISTORII + 1, 0)).toBe(true);
    expect(czyProponowacCzyszczenie(0, PROG_ROZMIARU_HISTORII + 1)).toBe(true);
  });

  it('zapis awaryjny w localStorage (limit 5 MB znaków): projekt > 5 MB nie mieści się, po wyczyszczeniu tak', () => {
    const LIMIT = 5_000_000;
    const dane = new Map<string, string>();
    const pamiec: PamiecAwaryjna = {
      get length() {
        return dane.size;
      },
      key: (i) => [...dane.keys()][i] ?? null,
      getItem: (k) => dane.get(k) ?? null,
      removeItem: (k) => void dane.delete(k),
      setItem: (k, v) => {
        if (v.length > LIMIT) throw new Error('QuotaExceededError');
        dane.set(k, v);
      },
    };
    const p = wzorzec();
    const wielki = { ...p, history: [...p.history, ...p.history, ...p.history] };
    expect(serializuj(wielki, true).length).toBeGreaterThan(LIMIT);
    const czas = new Date('2026-11-18T10:00:00Z');
    expect(zapiszAwaryjnie(wielki, [null], 'k', czas, 'z1', pamiec)).toBe(false);
    expect(zapiszAwaryjnie(bezHistorii(wielki), [null], 'k', czas, 'z2', pamiec)).toBe(true);
  });
});
