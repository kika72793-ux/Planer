import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { MAKS_NOTOWAN, type Notowanie, type Projekt } from '@/projekt/schemat';
import { serializuj, wczytajTekst } from '@/zapis/plik';

/*
 * Ryzyko etapu 18 (PLAN-V2): rozmiar pliku i czas autozapisu projektu z 2000 notowań. Mierzymy
 * to, co autozapis robi synchronicznie na głównym wątku — `serializuj` (zapis do IndexedDB jest
 * asynchroniczny) — oraz wczytanie takiego pliku. Rozgrzewka 3, najlepszy z 8. Próg 300 ms:
 * tak jak „batch 900” (`wydajnosc-batch.test.ts`, 300 ms z zapasem na instrumentację pokrycia);
 * na zwykłej maszynie wynik jest o rząd wielkości niższy.
 */
const PROG_MS = 300;
const POWTORZENIA = 8;

function projektZNotowaniami(): Projekt {
  const p = projektDemo();
  const sklepy = Array.from({ length: 4 }, (_, i) => ({
    id: `sklep-${i}`,
    name: `Sklep ${i}`,
    region: 'PL' as const,
    kind: 'store' as const,
  }));
  const quotes: Notowanie[] = Array.from({ length: MAKS_NOTOWAN }, (_, i) => ({
    id: `notowanie-${i}`,
    target: { kind: 'material', id: `material-${i % 50}` },
    shopId: `sklep-${i % 4}`,
    amount: 1000 + i,
    includesVat: true,
    unit: 'szt',
    date: '2026-05-01',
    source: { kind: 'shelf', note: 'cena z półki, zapisana przy kasie' },
    product: `Produkt ${i}`,
  }));
  return {
    ...p,
    costs: {
      priceSetId: 'x',
      region: 'PL',
      prices: {},
      vatRates: {},
      variants: {},
      budget: {},
      items: [],
      expenses: [],
      shops: sklepy,
      quotes,
    },
  } as Projekt;
}

function najlepszy(f: () => void): number {
  for (let k = 0; k < 3; k++) f();
  let min = Infinity;
  for (let k = 0; k < POWTORZENIA; k++) {
    const t = performance.now();
    f();
    min = Math.min(min, performance.now() - t);
  }
  return min;
}

describe('autozapis projektu z 2000 notowań', () => {
  const p = projektZNotowaniami();
  const tekst = serializuj(p);

  it('plik mieści się w rozsądnym rozmiarze (< 1 MB)', () => {
    expect(new TextEncoder().encode(tekst).length).toBeLessThan(1_048_576);
  });

  it(`serializacja trwa < ${PROG_MS} ms (najlepszy z ${POWTORZENIA}, rozgrzewka 3)`, () => {
    expect(najlepszy(() => void serializuj(p))).toBeLessThan(PROG_MS);
  });

  it(`wczytanie takiego pliku trwa < ${PROG_MS} ms i zachowuje notowania`, () => {
    expect(najlepszy(() => void wczytajTekst(tekst))).toBeLessThan(PROG_MS);
    const w = wczytajTekst(tekst);
    expect(w.ok && w.wartosc.projekt.costs?.quotes).toHaveLength(MAKS_NOTOWAN);
  });
});
