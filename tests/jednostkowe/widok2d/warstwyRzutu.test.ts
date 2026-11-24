import { describe, expect, it } from 'vitest';
import {
  KLUCZ_WARSTW_RZUTU,
  WARSTWY_RZUTU,
  czyWarstwaWidoczna,
  wczytajWarstwyRzutu,
  zapiszWarstwyRzutu,
} from '@/widok2d/warstwyRzutu';

// E22-10a: warstwy rzutu — preferencja urządzenia (klucz, domyślne, odporność na złe dane).

const pamiec = (v: string | null) => ({
  getItem: (k: string) => (k === KLUCZ_WARSTW_RZUTU ? v : null),
});

describe('warstwy rzutu', () => {
  it('klucz i lista warstw jak w ADR-051 p. 14', () => {
    expect(KLUCZ_WARSTW_RZUTU).toBe('planer-dzialki:warstwy-rzutu');
    expect([...WARSTWY_RZUTU].sort()).toEqual(
      ['meble', 'opisy', 'podklad', 'siatka', 'strefy', 'wymiary', 'wymiary-wewnetrzne'].sort(),
    );
  });
  it('brak zapisu, zły JSON, inna wersja, błąd pamięci → domyślne (bez wymiarów wewnętrznych)', () => {
    const domyslne = WARSTWY_RZUTU.filter((w) => w !== 'wymiary-wewnetrzne');
    for (const v of [null, '', 'x', '{"v":2,"w":["meble"]}', '[1]']) {
      expect([...wczytajWarstwyRzutu(pamiec(v))], String(v)).toEqual(domyslne);
    }
    const rzuca = {
      getItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect([...wczytajWarstwyRzutu(rzuca)]).toEqual(domyslne);
  });
  it('zapis i odczyt; nieznane nazwy pomijane; "wymiary" ≠ "wymiary-wewnetrzne"', () => {
    let zapis: string | null = null;
    const p = { setItem: (_: string, v: string) => (zapis = v) };
    expect(zapiszWarstwyRzutu(p, new Set(['wymiary-wewnetrzne', 'siatka']))).toBe(true);
    expect([...wczytajWarstwyRzutu(pamiec(zapis))]).toEqual(['wymiary-wewnetrzne', 'siatka']);
    expect(czyWarstwaWidoczna(zapis, 'wymiary')).toBe(false);
    const w = wczytajWarstwyRzutu(pamiec('{"v":1,"w":["meble","obca"]}'));
    expect([...w]).toEqual(['meble']);
  });
  it('zapis do niedostępnej lub pełnej pamięci → false', () => {
    expect(zapiszWarstwyRzutu(undefined, new Set())).toBe(false);
    expect(
      zapiszWarstwyRzutu(
        {
          setItem: () => {
            throw new Error('QuotaExceeded');
          },
        },
        new Set(),
      ),
    ).toBe(false);
  });
});
