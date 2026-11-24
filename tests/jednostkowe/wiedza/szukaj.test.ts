import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { schematIndeksuPoradnikow, type IndeksPoradnikow } from '@/wiedza/poradnik';
import { schematSlownika, type Slownik } from '@/wiedza/slownik';
import { normalizuj, szukaj, zbudujIndeksSzukania } from '@/wiedza/szukaj';

const K = 'tests/wzorcowe/';
const wczytaj = (p: string): unknown => JSON.parse(readFileSync(K + p, 'utf8'));
const slownik = schematSlownika.parse(wczytaj('poradniki-fikcyjne/slownik.json'));
const indeks = schematIndeksuPoradnikow.parse(wczytaj('poradniki-fikcyjne/indeks-szukania.json'));
const idx = zbudujIndeksSzukania(indeks, slownik);
const wzorce = wczytaj('wiedza.szukaj.json') as {
  zapytanie: string;
  limit: number;
  wyniki: unknown[];
}[];

describe('normalizuj', () => {
  it('małe litery, bez diakrytyków, ł → l', () => {
    expect(normalizuj('ŁĄKA Żółć ĘŚĆ Ńź')).toBe('laka zolc esc nz');
  });
});

describe('szukaj — wzorce ze skryptu szukaj-licz.py', () => {
  it('jest co najmniej 12 zapytań', () => expect(wzorce.length).toBeGreaterThanOrEqual(12));
  it.each(wzorce.map((w) => [w.zapytanie, w] as const))('zapytanie %j', (_, w) => {
    expect(szukaj(idx, w.zapytanie, w.limit)).toEqual(w.wyniki);
  });
  it('limit ≤ 0, NaN i brak słownika', () => {
    expect(szukaj(idx, 'sso', 0)).toEqual([]);
    expect(szukaj(idx, 'sso', Number.NaN)).toEqual([]);
    const bez = zbudujIndeksSzukania(indeks, null);
    expect(szukaj(bez, 'sso', 5).map((t) => t.id)).toEqual(['stan-surowy-otwarty']);
    expect(szukaj(bez, 'dach', 5)).toEqual([]); // planowany nie jest wyszukiwany
  });
});

describe('szukaj — właściwości', () => {
  const slowo = fc.stringMatching(/^[a-ząćęłńóśźż]{4,9}$/);
  it('hasło na 1. miejscu po swoim terminie i skrócie, wynik ≤ limit, bez powtórzeń', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.tuple(slowo, slowo), {
          minLength: 3,
          maxLength: 25,
          selector: (t) => t.join(' '),
        }),
        fc.integer({ min: 1, max: 6 }),
        (pary, limit) => {
          const s: Slownik = {
            ...slownik,
            zrodla: [],
            doUzupelnienia: pary.map(([a, b], i) => ({ klucz: `haslo-h${i}`, opis: `${a}${b}` })),
            hasla: pary.map(([a, b], i) => ({
              id: `h${i}`,
              termin: `${a} ${b}`,
              skrot: `sk${i}x`,
              status: 'do-uzupelnienia' as const,
            })),
          };
          const ix = zbudujIndeksSzukania({ wersja: '1', zastrzezenie: 'Z.', poradniki: [] }, s);
          for (const h of s.hasla) {
            for (const z of [h.termin, h.skrot ?? '']) {
              const w = szukaj(ix, z, limit);
              expect(w[0]?.id).toBe(h.id);
              expect(w.length).toBeLessThanOrEqual(limit);
              expect(new Set(w.map((t) => `${t.rodzaj}/${t.id}`)).size).toBe(w.length);
            }
          }
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe('szukaj — czas', () => {
  it('1000 wpisów: najlepszy z 15 pomiarów (po 3 rozgrzewkowych) < 5 ms', () => {
    const poradniki: IndeksPoradnikow['poradniki'] = Array.from({ length: 1000 }, (_, i) => ({
      slug: `p${i}`,
      tytul: `Poradnik numer ${i} o fundamentach i stropach`,
      etap: 'e',
      status: 'do-recenzji' as const,
      krotko: 'Krótki opis ścian, dachów i instalacji w domu jednorodzinnym.',
      slowa: ['mury', 'dach', 'woda'],
    }));
    const ix = zbudujIndeksSzukania({ wersja: '1', zastrzezenie: 'Z.', poradniki }, null);
    const zapytania = ['fundamentowa płyta', 'strop', 'instalacji domu', 'xyz'];
    const raz = () => {
      const t0 = performance.now();
      for (const z of zapytania) szukaj(ix, z, 10);
      return (performance.now() - t0) / zapytania.length;
    };
    for (let i = 0; i < 3; i++) raz();
    const najlepszy = Math.min(...Array.from({ length: 15 }, raz));
    expect(najlepszy).toBeLessThan(5);
  });
});
