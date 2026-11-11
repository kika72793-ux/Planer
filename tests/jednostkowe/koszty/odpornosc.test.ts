import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wczytajProces, type Proces } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import { schematCennika, type Cennik, type PozycjaCennika } from '@/koszty/cennik';
import { budzetCsv, kosztorysCsv, wydatkiCsv } from '@/koszty/csv';
import { kosztorys, type GrupaWariantow } from '@/koszty/kosztorys';
import type { PozycjaPrzedmiaru } from '@/koszty/przedmiar';
import type { Projekt } from '@/projekt/schemat';
import { KATALOG_WZORCOW } from './pomocnicze';

// E17-06: poprawki po recenzji etapu 17 — klucze z prototypu (B1) i kwoty poza zakresem (W2).

const DZIEN = '2035-01-01';
const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
async function proces(): Promise<Proces> {
  const w = await wczytajProces(async () =>
    JSON.parse(readFileSync(new URL('../../../dane/budowa/proces.json', import.meta.url), 'utf8')),
  );
  if (!w.ok) throw new Error(w.blad.join());
  return w.wartosc;
}
type Costs = NonNullable<Projekt['costs']>;
const costs = (c: Partial<Costs>): Pick<Projekt, 'costs'> => ({
  costs: {
    priceSetId: 'ceny-fikcyjne',
    region: 'PL',
    prices: {},
    vatRates: {},
    variants: {},
    budget: {},
    items: [],
    expenses: [],
    ...c,
  },
});
const pozycjaPrzedmiaru = (klucz: string): PozycjaPrzedmiaru => ({
  klucz,
  obiektId: 'dom-1',
  element: 'mebel',
  miary: { sztuki: 2 },
  opis: 'test',
  dopasowanie: {},
  ostrzezenia: [],
});
/** Cennik z jedną pozycją mebli o id, etapie i kluczu stawki = `klucz` (pomija schemat celowo). */
const cennikZKluczem = (klucz: string): Cennik => {
  const baza = schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
  const mebel = baza.pozycje.find((p) => p.element === 'mebel') as PozycjaCennika;
  return {
    ...baza,
    pozycje: [
      { ...mebel, id: klucz, etap: klucz, stawkaVat: klucz as PozycjaCennika['stawkaVat'] },
    ],
  };
};

const KLUCZE_PROTOTYPU = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'];

describe('B1: klucze z pliku równe nazwom z Object.prototype', async () => {
  const proc = await proces();
  it.each(KLUCZE_PROTOTYPU)('klucz %j: kosztorys, budżet i CSV liczą się bez wyjątku', (k) => {
    const proj = costs({
      items: [
        {
          id: k,
          name: 'Pozycja',
          stageId: k,
          unit: 'szt',
          quantity: 3,
          unitPrice: 1000,
          includesVat: false,
          vatKey: k,
        },
      ],
      expenses: [
        {
          id: 'w',
          date: DZIEN,
          stageId: k,
          kind: 'expense',
          amount: 5000,
          includesVat: false,
          vatKey: k,
          itemId: k,
          stepId: k,
          description: 'x',
          photos: [],
        },
      ],
    });
    const grupy: GrupaWariantow[] = [
      { id: k, element: 'mebel', warianty: [{ id: 'jedyny', pozycje: [k] }] },
    ];
    const kz = kosztorys(
      [pozycjaPrzedmiaru('dom-1/mebel/x')],
      cennikZKluczem(k),
      proj,
      null,
      DZIEN,
      {
        warianty: grupy,
      },
    );
    expect(kz.pozycje.map((p) => p.klucz)).toEqual([`dom-1/mebel/x|${k}`, `wlasna/${k}`]);
    for (const p of kz.pozycje) {
      expect(p.stawka).toEqual({ klucz: k, bp: null, zrodlo: 'brak' });
      expect(Number.isSafeInteger(p.bruttoGr)).toBe(true);
    }
    expect(kz.pozycje[0]?.cena?.pochodzenie).toBe('cennik-pl'); // nie „cena użytkownika” z prototypu
    expect(kz.razem).toEqual({
      nettoGr: 2 * 240_000 + 3000,
      vatGr: 0,
      bruttoGr: 2 * 240_000 + 3000,
    });
    expect(kz.bezStawki).toHaveLength(2);
    expect(kz.niepelny).toBe(true);

    const b = budzet(kz, proj, proc);
    const etap = b.etapy.find((e) => e.etap === k);
    expect(etap).toMatchObject({
      plan: { kwotaGr: 2 * 240_000 + 3000, zrodlo: 'kosztorys' },
      wydatkiGr: 5000,
      niepelny: true,
    });
    expect(b.razem.planGr).toBe(2 * 240_000 + 3000);
    expect(b.ostrzezenia.map((o) => o.rodzaj)).toEqual([
      'netto-bez-stawki',
      'nieznany-etap',
      'nieznany-krok',
    ]);

    const nazwy = { inny: 'Inny' };
    for (const csv of [
      kosztorysCsv(kz, { nazwyEtapow: nazwy }),
      wydatkiCsv(proj, { nazwyEtapow: nazwy }),
      budzetCsv(b, { nazwyEtapow: nazwy }),
    ]) {
      expect(csv).toMatch(new RegExp(`(\\r\\n|;)${k};`));
      expect(csv).not.toContain('function');
    }
  });
  it('własne wartości o takich kluczach (z JSON.parse) nadal działają', () => {
    const vatRates = JSON.parse('{"__proto__": 800, "constructor": 500}') as Record<string, number>;
    const budget = JSON.parse('{"__proto__": 12345}') as Record<string, number>;
    const proj = costs({
      vatRates,
      budget,
      items: ['__proto__', 'constructor'].map((k) => ({
        id: k,
        name: 'P',
        stageId: '__proto__',
        unit: 'szt' as const,
        quantity: 1,
        unitPrice: 10_000,
        includesVat: false,
        vatKey: k,
      })),
    });
    const kz = kosztorys([], cennikZKluczem('x'), proj, null, DZIEN);
    expect(kz.pozycje.map((p) => [p.stawka.bp, p.vatGr])).toEqual([
      [800, 800],
      [500, 500],
    ]);
    const b = budzet(kz, proj, { etapy: [] });
    expect(b.etapy[0]).toMatchObject({
      etap: '__proto__',
      plan: { kwotaGr: 12_345, zrodlo: 'reczny' },
    });
    expect(kosztorysCsv(kz, { nazwyEtapow: JSON.parse('{"__proto__": "Etap P"}') })).toContain(
      '\r\nEtap P;',
    );
  });
});

const MAKS = Number.MAX_SAFE_INTEGER;
const pozycjaWlasna = (id: string, stageId: string, quantity: number) => ({
  id,
  name: id,
  stageId,
  unit: 'szt' as const,
  quantity,
  unitPrice: 100_000_000_000,
  includesVat: false,
});

describe('W2: kwoty poza zakresem 2⁵³ − 1 gr', () => {
  it('pozycja ograniczona: pozaZakresem, niepełny, uwaga w wierszu CSV', () => {
    const proj = costs({ items: [pozycjaWlasna('x', 'dach', 10 ** 15)] });
    const kz = kosztorys([], cennikZKluczem('m'), proj, null, DZIEN);
    expect(kz.pozycje[0]?.bruttoGr).toBe(MAKS);
    expect(kz.pozaZakresem).toEqual(['wlasna/x']);
    expect(kz.niepelny).toBe(true);
    expect(kz.pozycje[0]?.ostrzezenia).toContain(
      'Kwota poza zakresem (wlasna/x) — ograniczona do największej liczby całkowitej',
    );
    const wiersz = kosztorysCsv(kz).split('\r\n')[1] ?? '';
    expect(wiersz.split(';').at(-1)).toContain('Kwota poza zakresem (wlasna/x)');
  });
  it('pozycje w zakresie, suma poza zakresem: niepełny, ostrzeżenie, pozaZakresem puste', () => {
    // 60 000 szt. × 10¹¹ gr = 6·10¹⁵ gr < 2⁵³; dwie takie pozycje to 1,2·10¹⁶ gr > 2⁵³.
    const proj = costs({
      vatRates: { 'vat-podstawowa': 0 },
      items: [pozycjaWlasna('a', 'dach', 60_000), pozycjaWlasna('b', 'dach', 60_000)],
    });
    const kz = kosztorys([], cennikZKluczem('m'), proj, null, DZIEN);
    expect(kz.pozaZakresem).toEqual([]);
    expect(kz.bezCeny.length + kz.bezStawki.length).toBe(2); // bez klucza stawki
    expect(kz.razem.bruttoGr).toBe(MAKS);
    expect(kz.niepelny).toBe(true);
    expect(kz.ostrzezenia.some((o) => o.startsWith('Kwota poza zakresem (razem)'))).toBe(true);
    expect(kz.ostrzezenia.some((o) => o.startsWith('Kwota poza zakresem (etap dach)'))).toBe(true);
  });
  it('suma ze stawką znaną — jedyną przyczyną „niepełny” jest zakres', () => {
    const items = ['a', 'b'].map((id) => ({
      ...pozycjaWlasna(id, 'dach', 60_000),
      includesVat: true,
      vatKey: 'vat-podstawowa',
    }));
    const kz = kosztorys(
      [],
      cennikZKluczem('m'),
      costs({ vatRates: { 'vat-podstawowa': 0 }, items }),
      null,
      DZIEN,
    );
    expect(kz.bezCeny.length + kz.bezStawki.length + kz.pozaZakresem.length).toBe(0);
    expect(kz.niepelny).toBe(true);
    const wPorzadku = kosztorys(
      [],
      cennikZKluczem('m'),
      costs({ vatRates: { 'vat-podstawowa': 0 }, items: items.slice(0, 1) }),
      null,
      DZIEN,
    );
    expect(wPorzadku.niepelny).toBe(false);
    expect(wPorzadku.pozaZakresem).toEqual([]);
  });
  it('budżet: suma planów poza zakresem — ostrzeżenie, razem niepełny, bez odchylenia w pb', () => {
    const proj = costs({
      vatRates: { 'vat-podstawowa': 0 },
      items: ['dach', 'stan-zero'].map((e) => ({
        ...pozycjaWlasna(e, e, 60_000),
        vatKey: 'vat-podstawowa',
      })),
    });
    const kz = kosztorys([], cennikZKluczem('m'), proj, null, DZIEN);
    expect(kz.niepelny).toBe(true); // suma kosztorysu też poza zakresem
    const b = budzet(kz, proj, { etapy: [] });
    expect(b.etapy.map((e) => e.plan?.kwotaGr)).toEqual([6e15, 6e15]);
    expect(b.etapy.every((e) => !e.niepelny)).toBe(true);
    expect(b.razem).toMatchObject({
      planGr: MAKS,
      odchylenieGr: -MAKS,
      odchylenieBp: null,
      niepelny: true,
    });
    expect(
      b.ostrzezenia.filter((o) => o.rodzaj === 'poza-zakresem').map((o) => o.komunikat),
    ).toEqual([
      'Kwota poza zakresem (plan razem) — ograniczona do największej liczby całkowitej',
      'Kwota poza zakresem (odchylenie razem) — ograniczona do największej liczby całkowitej',
    ]);
  });
  it('budżet: wydatki etapu poza zakresem — etap niepełny, ostrzeżenie z etapem', () => {
    // 90 072 wydatki × 10¹¹ gr > 2⁵³ − 1 gr.
    const expenses = Array.from({ length: 90_072 }, (_, i) => ({
      id: `w-${i}`,
      date: DZIEN,
      stageId: 'dach',
      kind: 'expense' as const,
      amount: 100_000_000_000,
      includesVat: true,
      description: 'x',
      photos: [],
    }));
    const proj = costs({ budget: { dach: 100 }, expenses });
    const b = budzet(kosztorys([], cennikZKluczem('m'), proj, null, DZIEN), proj, { etapy: [] });
    expect(b.etapy[0]).toMatchObject({
      etap: 'dach',
      wydatkiGr: MAKS,
      odchylenieGr: MAKS - 100,
      odchylenieBp: null,
      niepelny: true,
    });
    expect(b.razem.niepelny).toBe(true);
    expect(b.ostrzezenia.find((o) => o.rodzaj === 'poza-zakresem')).toEqual({
      rodzaj: 'poza-zakresem',
      etap: 'dach',
      komunikat:
        'Kwota poza zakresem (wydatki etapu dach) — ograniczona do największej liczby całkowitej',
    });
  });
});
