import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { eksportBazyCen, importBazyCen, MAKS_ROZMIAR_PLIKU_CEN } from '@/koszty/plikCen';
import type { Notowanie, Projekt, Sklep } from '@/projekt/schemat';
import { KATALOG_WZORCOW, wczytajWzorzec } from './pomocnicze';

const dom = wczytajWzorzec('ceny-dom');
const DZIEN = '2026-06-01';
const SKLEPY = dom.costs?.shops ?? [];
const NOTOWANIA = dom.costs?.quotes ?? [];
const pusty = (): Pick<Projekt, 'costs'> => ({ costs: { shops: [], quotes: [] } }) as never;
const zBaza = (shops: Sklep[], quotes: Notowanie[]): Pick<Projekt, 'costs'> =>
  ({ costs: { shops, quotes } }) as never;

const blad = (w: ReturnType<typeof importBazyCen>): string[] => {
  if (w.ok) throw new Error('Oczekiwano porażki');
  return w.blad;
};
const dane = (w: ReturnType<typeof importBazyCen>) => {
  if (!w.ok) throw new Error(w.blad.join('; '));
  return w.wartosc;
};
const plik = (shops: unknown[], quotes: unknown[], reszta: object = {}) =>
  JSON.stringify({ format: 'planer-ceny', version: 1, exported: DZIEN, shops, quotes, ...reszta });

describe('eksport pliku cen', () => {
  it('wzorzec ceny-dom = ręczny ceny-dom.ceny.json bajt w bajt', () => {
    const oczekiwany = readFileSync(`${KATALOG_WZORCOW}ceny-dom.ceny.json`, 'utf8');
    expect(eksportBazyCen(dom, DZIEN)).toBe(oczekiwany);
  });

  it('bez kosztorysu: pusty plik z nagłówkiem, bez danych projektu', () => {
    const t = JSON.parse(eksportBazyCen({}, DZIEN)) as Record<string, unknown>;
    expect(t).toEqual({
      format: 'planer-ceny',
      version: 1,
      exported: DZIEN,
      shops: [],
      quotes: [],
    });
  });
});

describe('import pliku cen', () => {
  it('eksport → import do pustego kosztorysu odtwarza bazę', () => {
    const w = dane(importBazyCen(eksportBazyCen(dom, DZIEN), pusty()));
    expect(w.shops).toEqual(SKLEPY);
    expect(w.quotes).toEqual(NOTOWANIA);
    expect(w.pominiete).toBe(0);
    expect(w.zmienioneId).toBe(0);
  });

  it('import dwa razy tego samego → 0 nowych notowań i sklepów', () => {
    const tekst = eksportBazyCen(dom, DZIEN);
    const w = dane(importBazyCen(tekst, dom));
    expect(w.quotes).toEqual([]);
    expect(w.shops).toEqual([]);
    expect(w.pominiete).toBe(NOTOWANIA.length);
    expect(w.zmienioneId).toBe(0);
  });

  it('łączy sklepy po nazwie i regionie (wielkość liter bez znaczenia), przepina notowania', () => {
    const baza = zBaza([{ id: 'moj', name: 'Sklep A', region: '14', kind: 'store' }], []);
    const t = plik(
      [{ id: 'obcy', name: 'sklep a ', region: '14', kind: 'online' }],
      [nowe('n-1', 'obcy')],
    );
    const w = dane(importBazyCen(t, baza));
    expect(w.shops).toEqual([]);
    expect(w.quotes[0]?.shopId).toBe('moj');
  });

  it('ten sam sklep w innym regionie to inny sklep', () => {
    const baza = zBaza([{ id: 'moj', name: 'Sklep A', region: '14', kind: 'store' }], []);
    const t = plik([{ id: 'moj', name: 'Sklep A', region: '12', kind: 'store' }], []);
    const w = dane(importBazyCen(t, baza));
    expect(w.shops).toHaveLength(1);
    expect(w.shops[0]?.id).toBe('moj-2');
    expect(w.zmienioneId).toBe(1);
  });

  it('kolizja id notowania z inną treścią → nowe id', () => {
    const baza = zBaza(SKLEPY.slice(0, 1), [nowe('n-1', 'sklep-a')]);
    const inne = { ...nowe('n-1', 'sklep-a'), amount: 999 };
    const w = dane(importBazyCen(plik(SKLEPY.slice(0, 1), [inne, { ...inne, id: 'n-1-2' }]), baza));
    expect(w.quotes.map((q) => q.id)).toEqual(['n-1-2']);
    expect(w.pominiete).toBe(1);
    expect(w.zmienioneId).toBe(1);
  });

  it('niepoprawny szablon: sklep przyjęty bez searchUrl, licznik w wyniku, poprawny zostaje', () => {
    const t = plik(
      [
        {
          id: 'zly',
          name: 'Zły',
          region: 'PL',
          kind: 'online',
          searchUrl: 'https://u@a.example/?q={q}',
        },
        {
          id: 'dobry',
          name: 'Dobry',
          region: 'PL',
          kind: 'online',
          searchUrl: 'https://b.example/?q={q}',
        },
      ],
      [],
    );
    const w = dane(importBazyCen(t, pusty()));
    expect(w.odrzuconeSzablony).toBe(1);
    const zly = w.shops.find((s) => s.id === 'zly');
    expect(zly).toBeDefined();
    expect(zly && 'searchUrl' in zly).toBe(false);
    expect(w.shops.find((s) => s.id === 'dobry')?.searchUrl).toBe('https://b.example/?q={q}');
  });

  it('nowe id omija całą wspólną przestrzeń: obiekty, pozycje, wydatki, sklepy, notowania', () => {
    const baza = {
      objects: [{ id: 'dom-x' }],
      costs: {
        items: [{ id: 'poz-x' }],
        expenses: [{ id: 'wyd-1' }],
        shops: [{ id: 'sklep-z', name: 'Z', region: 'PL', kind: 'store' }],
        quotes: [],
      },
    } as never;
    const t = plik(
      [
        { id: 'wyd-1', name: 'Obcy', region: 'PL', kind: 'other' },
        { id: 'dom-x', name: 'Obcy 2', region: 'PL', kind: 'other' },
      ],
      [
        { ...nowe('poz-x', 'wyd-1'), amount: 11 },
        { ...nowe('sklep-z', 'wyd-1'), amount: 12 },
      ],
    );
    const w = dane(importBazyCen(t, baza));
    expect(w.shops.map((s) => s.id)).toEqual(['wyd-1-2', 'dom-x-2']);
    expect(w.quotes.map((q) => q.id)).toEqual(['poz-x-2', 'sklep-z-2']);
    expect(w.quotes.every((q) => q.shopId === 'wyd-1-2')).toBe(true);
    expect(w.zmienioneId).toBe(4);
    const wszystkie = [...w.shops, ...w.quotes].map((x) => x.id);
    expect(new Set(wszystkie).size).toBe(wszystkie.length);
  });

  it('duplikaty w samym pliku są pomijane', () => {
    const t = plik(SKLEPY.slice(0, 1), [nowe('a', 'sklep-a'), nowe('b', 'sklep-a')]);
    const w = dane(importBazyCen(t, pusty()));
    expect(w.quotes).toHaveLength(1);
    expect(w.pominiete).toBe(1);
  });

  it('porażki z komunikatem, nie wyjątek', () => {
    const ok = eksportBazyCen(dom, DZIEN);
    expect(blad(importBazyCen('nie json', pusty()))[0]).toMatch(/JSON/);
    expect(blad(importBazyCen('[1]', pusty()))[0]).toMatch(/format/);
    expect(blad(importBazyCen(ok.replace('planer-ceny', 'inny'), pusty()))[0]).toMatch(/format/);
    expect(blad(importBazyCen(ok.replace('"version": 1', '"version": 2'), pusty()))[0]).toMatch(
      /wersja pliku cen \(2\)/,
    );
    expect(
      blad(importBazyCen(plik([], [], { __proto__: 1 }).replace('{', '{"__proto__":1,'), pusty())),
    ).not.toEqual([]);
    expect(blad(importBazyCen(plik([], [{ id: 'x' }]), pusty())).length).toBeGreaterThan(0);
    expect(blad(importBazyCen(plik([], [nowe('x', 'brak')]), pusty()))[0]).toMatch(
      /nieznany sklep/,
    );
    const dwa = [SKLEPY[0], SKLEPY[0]];
    expect(blad(importBazyCen(plik(dwa, []), pusty()))[0]).toMatch(/Powtórzony/);
  });

  it('pola opcjonalne przechodzą eksport i import bez zmian', () => {
    const sklep: Sklep = {
      id: 'pelny',
      name: 'Pełny',
      region: 'PL',
      kind: 'online',
      searchUrl: 'https://przyklad.invalid/szukaj?q={q}',
      delivery: { amount: 1500, includesVat: true },
      note: 'uwaga',
    };
    const n: Notowanie = {
      ...nowe('pelne', 'pelny'),
      source: { kind: 'offer', note: 'oferta mailem' },
      product: 'Cement 25 kg',
      code: 'AB-12',
    };
    const baza = zBaza([sklep], [n]);
    const w = dane(importBazyCen(eksportBazyCen(baza, DZIEN), pusty()));
    expect(w.shops).toEqual([sklep]);
    expect(w.quotes).toEqual([n]);
    expect(Object.keys(JSON.parse(eksportBazyCen(baza, DZIEN)).quotes[0])).toEqual([
      'id',
      'target',
      'shopId',
      'amount',
      'includesVat',
      'unit',
      'date',
      'source',
      'product',
      'code',
    ]);
  });

  it('JSON null i błędna data eksportu → porażka', () => {
    expect(blad(importBazyCen('null', pusty()))[0]).toMatch(/format/);
    expect(blad(importBazyCen(plik([], [], { exported: 'wczoraj' }), pusty()))[0]).toMatch(
      /exported/,
    );
  });

  it('długie id przy kolizji mieści się w 64 znakach', () => {
    const dlugie = 'a'.repeat(64);
    const baza = zBaza([{ id: dlugie, name: 'X', region: 'PL', kind: 'other' }], []);
    const w = dane(
      importBazyCen(plik([{ id: dlugie, name: 'Y', region: 'PL', kind: 'other' }], []), baza),
    );
    expect(w.shops[0]?.id).toHaveLength(64);
    expect(w.shops[0]?.id.endsWith('-2')).toBe(true);
  });

  it('1 MB przechodzi próg, 1 MB + 1 B nie', () => {
    const baza = plik([], [], {});
    const dopelnienie = (n: number) => baza.replace('{', `{"x":"${'a'.repeat(n)}",`);
    const granica = MAKS_ROZMIAR_PLIKU_CEN;
    const n = granica - new TextEncoder().encode(dopelnienie(0)).length;
    const dokladnie = dopelnienie(n);
    expect(new TextEncoder().encode(dokladnie).length).toBe(granica);
    // Rozmiar OK, ale nieznane pole „x” → porażka ze schematu, nie z rozmiaru.
    expect(blad(importBazyCen(dokladnie, pusty()))[0]).not.toMatch(/1 MB/);
    expect(blad(importBazyCen(dopelnienie(n + 1), pusty()))[0]).toMatch(/1 MB/);
  });

  it('2001 notowań → porażka; 2000 przechodzi', () => {
    const lista = (k: number) =>
      Array.from({ length: k }, (_, i) => ({ ...nowe(`n-${i}`, 'sklep-a'), amount: i + 1 }));
    const s = SKLEPY.slice(0, 1);
    expect(dane(importBazyCen(plik(s, lista(2000)), pusty())).quotes).toHaveLength(2000);
    expect(blad(importBazyCen(plik(s, lista(2001)), pusty())).join(' ')).toMatch(/2000/);
  });

  it('limity po scaleniu: notowania i sklepy', () => {
    const baza = zBaza(
      SKLEPY.slice(0, 1),
      Array.from({ length: 1999 }, (_, i) => ({ ...nowe(`s-${i}`, 'sklep-a'), amount: i + 1 })),
    );
    const t = plik(SKLEPY.slice(0, 1), [
      { ...nowe('x-1', 'sklep-a'), amount: 5000 },
      { ...nowe('x-2', 'sklep-a'), amount: 5001 },
    ]);
    expect(blad(importBazyCen(t, baza))[0]).toMatch(/2000 notowań/);
    const wiele = Array.from({ length: 12 }, (_, i) => ({
      id: `m-${i}`,
      name: `M ${i}`,
      region: 'PL',
      kind: 'other',
    }));
    expect(blad(importBazyCen(plik(wiele, []), zBaza(SKLEPY, [])))[0]).toMatch(/12 sklepów/);
  });

  it('własność: import(eksport(b)) ≡ b', () => {
    const podzbior = fc.array(fc.boolean(), {
      minLength: NOTOWANIA.length,
      maxLength: NOTOWANIA.length,
    });
    fc.assert(
      fc.property(podzbior, (maska) => {
        const quotes = NOTOWANIA.filter((_, i) => maska[i]);
        const baza = zBaza(SKLEPY, quotes);
        const w = dane(importBazyCen(eksportBazyCen(baza, DZIEN), pusty()));
        expect(w.shops).toEqual(SKLEPY);
        expect(w.quotes).toEqual(quotes);
        const drugi = dane(importBazyCen(eksportBazyCen(baza, DZIEN), baza));
        expect(drugi.quotes).toEqual([]);
        expect(drugi.pominiete).toBe(quotes.length);
      }),
      { numRuns: 40 },
    );
  });

  it('2000 notowań importuje się szybko (rozgrzewka 3, najlepszy z 5 < 150 ms)', () => {
    const lista = Array.from({ length: 2000 }, (_, i) => ({
      ...nowe(`n-${i}`, 'sklep-a'),
      amount: i + 1,
    }));
    const t = plik(SKLEPY.slice(0, 1), lista);
    const baza = zBaza(SKLEPY, NOTOWANIA);
    for (let i = 0; i < 3; i++) importBazyCen(t, baza);
    let naj = Infinity;
    for (let i = 0; i < 5; i++) {
      const p = performance.now();
      importBazyCen(t, pusty());
      naj = Math.min(naj, performance.now() - p);
    }
    expect(naj).toBeLessThan(150);
  });
});

function nowe(id: string, shopId: string): Notowanie {
  return {
    id,
    target: { kind: 'material', id: 'cement' },
    shopId,
    amount: 1500,
    includesVat: true,
    unit: 'opak',
    date: '2026-05-01',
    source: { kind: 'receipt' },
  };
}
