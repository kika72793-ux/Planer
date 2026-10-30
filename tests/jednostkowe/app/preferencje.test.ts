import { describe, expect, it } from 'vitest';
import {
  KLUCZ_PODZIALU,
  KLUCZ_WIDOKU,
  wczytajPreferencje,
  zapiszPreferencje,
} from '@/app/preferencje';

const pamiec = (dane: Record<string, string>) => ({
  getItem: (k: string) => dane[k] ?? null,
  setItem: (k: string, v: string) => void (dane[k] = v),
});
const DOMYSLNE = { widok: '2d', podzial: 50 };

describe('wczytajPreferencje', () => {
  it('brak pamięci i puste dane → domyślne', () => {
    expect(wczytajPreferencje(undefined)).toEqual(DOMYSLNE);
    expect(wczytajPreferencje(pamiec({}))).toEqual(DOMYSLNE);
  });
  it('poprawne wartości', () => {
    expect(wczytajPreferencje(pamiec({ [KLUCZ_WIDOKU]: '2d+3d', [KLUCZ_PODZIALU]: '65' }))).toEqual(
      {
        widok: '2d+3d',
        podzial: 65,
      },
    );
    expect(wczytajPreferencje(pamiec({ [KLUCZ_WIDOKU]: '3d' })).widok).toBe('3d');
  });
  it.each(['55.5', '5e1', ' 50', '19', '81', 'abc', '', '-30', '050x'])(
    'zły podział %j → 50',
    (v) => {
      expect(wczytajPreferencje(pamiec({ [KLUCZ_PODZIALU]: v })).podzial).toBe(50);
    },
  );
  it('zły widok → 2d, a uszkodzenie jednego klucza nie kasuje drugiego', () => {
    const w = wczytajPreferencje(pamiec({ [KLUCZ_WIDOKU]: '4d', [KLUCZ_PODZIALU]: '30' }));
    expect(w).toEqual({ widok: '2d', podzial: 30 });
  });
  it('getItem rzuca (SecurityError) → domyślne', () => {
    const rzuca = {
      getItem: () => {
        throw new DOMException('x', 'SecurityError');
      },
    };
    expect(wczytajPreferencje(rzuca)).toEqual(DOMYSLNE);
  });
});

describe('zapiszPreferencje', () => {
  it('zapisuje tylko podane pola', () => {
    const dane: Record<string, string> = {};
    expect(zapiszPreferencje(pamiec(dane), { podzial: 70 })).toBe(true);
    expect(dane).toEqual({ [KLUCZ_PODZIALU]: '70' });
    zapiszPreferencje(pamiec(dane), { widok: '3d' });
    expect(dane[KLUCZ_WIDOKU]).toBe('3d');
  });
  it('brak pamięci lub błąd setItem → false', () => {
    expect(zapiszPreferencje(undefined, { widok: '3d' })).toBe(false);
    const pelna = {
      setItem: () => {
        throw new DOMException('x', 'QuotaExceededError');
      },
    };
    expect(zapiszPreferencje(pelna, { widok: '3d' })).toBe(false);
  });
});
