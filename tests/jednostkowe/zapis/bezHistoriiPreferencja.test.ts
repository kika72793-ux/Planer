import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  KLUCZ_PLIK_BEZ_HISTORII,
  plikBezHistorii,
  ustawPlikBezHistorii,
} from '@/zapis/bezHistorii';

/** Preferencja „Zapisz plik bez historii” — pamięć wstrzykiwana przez `localStorage` globalny. */
function pamiecTestowa() {
  const dane = new Map<string, string>();
  return {
    dane,
    getItem: (k: string) => dane.get(k) ?? null,
    setItem: (k: string, v: string) => void dane.set(k, v),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('preferencja pliku bez historii', () => {
  it('domyślnie wyłączona; zapis i odczyt przełączają ją', () => {
    const p = pamiecTestowa();
    vi.stubGlobal('localStorage', p);
    expect(plikBezHistorii()).toBe(false);
    ustawPlikBezHistorii(true);
    expect(p.dane.get(KLUCZ_PLIK_BEZ_HISTORII)).toBe('1');
    expect(plikBezHistorii()).toBe(true);
    ustawPlikBezHistorii(false);
    expect(p.dane.get(KLUCZ_PLIK_BEZ_HISTORII)).toBe('0');
    expect(plikBezHistorii()).toBe(false);
  });

  it('brak pamięci albo wyjątki: false i bez rzucania', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(plikBezHistorii()).toBe(false);
    expect(() => ustawPlikBezHistorii(true)).not.toThrow();
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('zablokowane');
      },
      setItem: () => {
        throw new Error('pełna');
      },
    });
    expect(plikBezHistorii()).toBe(false);
    expect(() => ustawPlikBezHistorii(true)).not.toThrow();
  });
});
