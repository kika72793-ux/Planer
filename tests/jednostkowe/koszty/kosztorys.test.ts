import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import vatDane from '@reguly-dane/VAT.json';
import { schematCennika, type Cennik } from '@/koszty/cennik';
import { kosztorys, opisSum, type GrupaWariantow } from '@/koszty/kosztorys';
import { przedmiar, type PozycjaPrzedmiaru } from '@/koszty/przedmiar';
import type { Projekt } from '@/projekt/schemat';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import { KATALOG_WZORCOW, wczytajWzorzec, ZALOZENIA } from './pomocnicze';
import { najlepszyCzasMs } from '../pomocnicze/czas';

const DZIEN = '2027-03-01';
const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const cennik = (): Cennik => schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
const costsBaza = (): NonNullable<Projekt['costs']> => ({
  priceSetId: 'ceny-fikcyjne',
  region: 'PL',
  prices: {},
  vatRates: {},
  variants: {},
  budget: {},
  items: [],
  expenses: [],
});
const z = (costs?: Partial<NonNullable<Projekt['costs']>>) => ({
  costs: costs ? { ...costsBaza(), ...costs } : undefined,
});

// Zestaw VAT fikcyjny (akt „TEST”): jedna zweryfikowana stawka — nie jest to prawdziwa stawka.
const AKT = { publikator: 'Dz.U.', rok: 2000, pozycja: 9999, tytul: 'Akt TEST (fikcyjny)' };
function zestawVat(): Zestaw {
  const w = wczytajZestaw({
    id: 'TEST-VAT',
    nazwa: 'Zestaw testowy',
    wersja: '1.0.0',
    stanPrawnyNa: '2026-01-01',
    tekstyJednolite: [AKT],
    doUzupelnienia: [],
    reguly: [
      {
        id: 'vat-podstawowa-v1',
        klucz: 'vat-podstawowa',
        nazwa: 'Stawka testowa',
        rodzaj: 'stawka-vat',
        akt: AKT,
        jednostka: { artykul: '1', ustep: '2' },
        cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
        progi: [{ nazwa: 'stawka', wartosc: 1234, jednostka: 'punkty-bazowe' }],
        obowiazujeOd: '2001-01-01',
        obowiazujeDo: '2030-12-31',
        weryfikacja: {
          status: 'zweryfikowana',
          data: '2026-01-01',
          kto: 'test',
          tekstJednolity: AKT,
        },
      },
    ],
  });
  if (!w.ok) throw new Error(w.blad.join('\n'));
  return w.wartosc;
}

const przedm = (
  element: PozycjaPrzedmiaru['element'],
  miary: PozycjaPrzedmiaru['miary'],
  dop = {},
) =>
  ({
    klucz: `o-1/${element}`,
    element,
    obiektId: 'o-1',
    dopasowanie: dop,
    miary,
    opis: '',
    ostrzezenia: [],
  }) satisfies PozycjaPrzedmiaru;

describe('wzorzec kosztorys-dom: ręczny kosztorys (kosztorys-licz.py)', () => {
  const projekt = wczytajWzorzec('kosztorys-dom');
  const oczekiwany = czytaj('kosztorys-dom.kosztorys.json') as {
    niepelny: boolean;
    pozycje: {
      klucz: string;
      etap: string;
      ilosc: number;
      nettoGr: number;
      vatGr: number;
      bruttoGr: number;
    }[];
    etapy: Record<string, { nettoGr: number; vatGr: number; bruttoGr: number; pozycji: number }>;
    razem: { nettoGr: number; vatGr: number; bruttoGr: number };
  };
  const grupy = (czytaj('kosztorys-dom.warianty-fikcyjne.json') as { grupy: GrupaWariantow[] })
    .grupy;
  const k = kosztorys(przedmiar(projekt, null, ZALOZENIA), cennik(), projekt, null, DZIEN, {
    warianty: grupy,
  });

  it('te same pozycje i te same kwoty co do grosza', () => {
    expect(k.pozycje.map((p) => p.klucz).sort()).toEqual(
      oczekiwany.pozycje.map((p) => p.klucz).sort(),
    );
    for (const o of oczekiwany.pozycje) {
      const p = k.pozycje.find((x) => x.klucz === o.klucz);
      expect([p?.ilosc, p?.nettoGr, p?.vatGr, p?.bruttoGr], o.klucz).toEqual([
        o.ilosc,
        o.nettoGr,
        o.vatGr,
        o.bruttoGr,
      ]);
    }
  });
  it('sumy etapów i suma brutto', () => {
    expect(Object.fromEntries(k.etapy.map(({ etap, ...s }) => [etap, s]))).toEqual(
      oczekiwany.etapy,
    );
    expect(k.razem).toEqual(oczekiwany.razem);
    expect(k.niepelny).toBe(oczekiwany.niepelny);
    expect(k.bezStawki).toEqual(['wlasna/wlasna-2']);
    expect(k.bezCeny).toEqual([]);
  });
  it('wariant „tylko robocizna” wyklucza materiał ścian zewnętrznych', () => {
    expect(k.pozycje.some((p) => p.pozycjaCennikaId === 'sciany-zewnetrzne-material')).toBe(false);
    expect(k.pozycje.some((p) => p.pozycjaCennikaId === 'sciany-zewnetrzne-robocizna')).toBe(true);
  });
  it('pochodzenie cen: nadpisanie użytkownika, cena regionu, cena PL', () => {
    const poch = (id: string) =>
      k.pozycje.find((p) => p.pozycjaCennikaId === id)?.cena?.pochodzenie;
    expect(poch('okna-material')).toBe('uzytkownik');
    expect(poch('dach-robocizna')).toBe('cennik-pl');
    expect(k.pozycje.find((p) => p.klucz === 'wlasna/wlasna-1')?.stawka.zrodlo).toBe('uzytkownik');
  });
  it('suma = suma zaokrąglonych pozycji; sumy per element, rodzaj i etap się zgadzają', () => {
    const s = (f: (p: (typeof k.pozycje)[number]) => boolean) =>
      k.pozycje.filter(f).reduce((a, p) => a + p.bruttoGr, 0);
    expect(s(() => true)).toBe(k.razem.bruttoGr);
    for (const [el, v] of Object.entries(k.perElement)) {
      expect(s((p) => (p.element ?? 'wlasna') === el)).toBe(v.bruttoGr);
    }
    for (const [r, v] of Object.entries(k.perRodzaj))
      expect(s((p) => p.rodzaj === r)).toBe(v.bruttoGr);
    expect(opisSum(k)).toContain('(niepełny)');
  });
  it('wariant domyślny (brak wyboru) liczy materiał i robociznę', () => {
    const bez = { ...projekt, costs: { ...(projekt.costs as object), variants: {} } } as Projekt;
    const w = kosztorys(przedmiar(bez, null, ZALOZENIA), cennik(), bez, null, DZIEN, {
      warianty: grupy,
    });
    expect(w.pozycje.some((p) => p.pozycjaCennikaId === 'sciany-zewnetrzne-material')).toBe(true);
  });
  it('liczy się szybko: dom + 200 pozycji < 10 ms', () => {
    const items = Array.from({ length: 200 }, (_, i) => ({
      id: `w-${i}`,
      name: `Pozycja ${i}`,
      stageId: 'stan-zero',
      unit: 'szt' as const,
      quantity: i + 1,
      unitPrice: 1000 + i,
      includesVat: false,
      vatKey: 'vat-podstawowa',
    }));
    const duzy = { ...projekt, costs: { ...(projekt.costs as object), items } } as Projekt;
    const p = przedmiar(duzy, null, ZALOZENIA);
    const cn = cennik();
    let w = kosztorys(p, cn, duzy, null, DZIEN);
    const czas = najlepszyCzasMs(() => {
      w = kosztorys(p, cn, duzy, null, DZIEN);
    });
    expect(czas).toBeLessThan(10);
    expect(w.pozycje.length).toBeGreaterThan(200);
  });
});

describe('ceny: pierwszeństwo, region, data', () => {
  const c = cennik();
  const poz = c.pozycje.find((p) => p.id === 'okna-material');
  const sciany = c.pozycje.find((p) => p.id === 'sciany-zewnetrzne-material');
  if (!poz || !sciany) throw new Error();
  const ZRODLO = { rodzaj: 'poglądowa' as const, opis: 'fikcja' };
  const cena = (kwotaGr: number, region: string, data: string) => ({
    kwotaGr,
    zawieraVat: false,
    region,
    data,
    zrodlo: ZRODLO,
  });
  const maly = (ceny: ReturnType<typeof cena>[]): Cennik => ({
    ...c,
    pozycje: [{ ...poz, ceny: ceny as never }],
  });
  const wiersz = (cn: Cennik, costs?: Partial<NonNullable<Projekt['costs']>>) =>
    kosztorys([przedm('okna', { sztuki: 2, poleMm2: 1 })], cn, z(costs), null, DZIEN).pozycje[0];

  it('cena regionu wygrywa z PL, a nadpisanie użytkownika z obiema', () => {
    const cn = maly([cena(100, 'PL', '2026-01-01'), cena(150, '14', '2026-01-01')]);
    expect(wiersz(cn, { region: '14' })?.cena?.kwotaGr).toBe(150);
    expect(wiersz(cn, { region: '14' })?.cena?.pochodzenie).toBe('cennik-region');
    expect(wiersz(cn, { region: '02' })?.cena?.pochodzenie).toBe('cennik-pl');
    expect(wiersz(cn, { region: 'PL' })?.cena?.kwotaGr).toBe(100);
    expect(wiersz(cn)?.cena?.kwotaGr).toBe(100);
    const u = {
      'okna-material': { amount: 7, includesVat: false, date: '2026-05-05', source: 'ja' },
    };
    const w = wiersz(cn, { region: '14', prices: u });
    expect(w?.cena).toMatchObject({ kwotaGr: 7, pochodzenie: 'uzytkownik', zrodlo: 'ja' });
    expect(w?.nettoGr).toBe(14);
  });
  it('w regionie wygrywa najnowsza data', () => {
    const cn = maly([
      cena(100, '14', '2026-01-01'),
      cena(300, '14', '2026-06-01'),
      cena(200, '14', '2026-03-01'),
    ]);
    expect(wiersz(cn, { region: '14' })?.cena?.kwotaGr).toBe(300);
  });
  it('brak ceny: wartość 0, ostrzeżenie, kosztorys niepełny', () => {
    const k = kosztorys([przedm('okna', { sztuki: 2 })], maly([]), z(), null, DZIEN);
    expect(k.pozycje[0]).toMatchObject({ cena: null, nettoGr: 0, bruttoGr: 0 });
    expect(k.pozycje[0]?.ostrzezenia).toContain('Brak ceny — wpisz swoją');
    expect(k.niepelny).toBe(true);
    expect(k.bezCeny).toEqual(['o-1/okna|okna-material']);
  });
  it('brak pozycji cennika dla elementu → ostrzeżenie kosztorysu, nie wyjątek', () => {
    const k = kosztorys([przedm('mebel', { sztuki: 1 })], maly([]), z(), null, DZIEN);
    expect(k.pozycje).toEqual([]);
    expect(k.ostrzezenia[0]).toContain('Brak pozycji cennika');
  });
  it('cennik inny niż w projekcie → ostrzeżenie', () => {
    const k = kosztorys([], c, z({ priceSetId: 'inny' }), null, DZIEN);
    expect(k.ostrzezenia[0]).toContain('„inny”');
  });
  it('pozycje wycofane są pomijane, zapas zwiększa ilość', () => {
    const wycofana = {
      ...maly([cena(1000, 'PL', '2026-01-01')]),
      pozycje: [{ ...poz, wycofana: true, ceny: [] }],
    };
    expect(kosztorys([przedm('okna', { sztuki: 1 })], wycofana, z(), null, DZIEN).pozycje).toEqual(
      [],
    );
    const zapas = { ...maly([cena(1000, 'PL', '2026-01-01')]) };
    (zapas.pozycje[0] as { zapasBp?: number }).zapasBp = 1000;
    expect(
      kosztorys([przedm('okna', { sztuki: 2 })], zapas, z(), null, DZIEN).pozycje[0]?.nettoGr,
    ).toBe(2200);
  });
});

describe('dopasowanie do pozycji cennika', () => {
  const baza = cennik();
  const mebel = baza.pozycje.find((p) => p.id === 'mebel-material');
  if (!mebel) throw new Error();
  const wspolne = { ...mebel, jednostka: 'szt' as const, ceny: [] };
  const cn: Cennik = {
    ...baza,
    pozycje: [
      { ...wspolne, id: 'mebel-ogolny' },
      { ...wspolne, id: 'mebel-kuchnia', dopasowanie: { kategoria: 'kuchnia' } },
      { ...wspolne, id: 'mebel-lodowka', dopasowanie: { catalogId: 'lodowka' } },
      { ...wspolne, id: 'mebel-inny', dopasowanie: { catalogId: 'sofa' } },
    ],
  };
  const id = (dop: object) =>
    kosztorys([przedm('mebel', { sztuki: 1 }, dop)], cn, z(), null, DZIEN).pozycje.map(
      (p) => p.pozycjaCennikaId,
    );
  it('najbardziej szczegółowa pozycja danego rodzaju: catalogId > kategoria > ogólna', () => {
    expect(id({ catalogId: 'lodowka', kategoria: 'kuchnia' })).toEqual(['mebel-lodowka']);
    expect(id({ catalogId: 'zmywarka', kategoria: 'kuchnia' })).toEqual(['mebel-kuchnia']);
    expect(id({ catalogId: 'lozko', kategoria: 'sypialnia' })).toEqual(['mebel-ogolny']);
    expect(id({})).toEqual(['mebel-ogolny']);
  });
  it('materiał i robocizna sumują się, komplet osobno; kpl bez sztuk to 1', () => {
    const k = kosztorys(
      [przedm('posadzka', { poleMm2: 2_000_000 }, { wykonczenie: 'x' }), przedm('obiekt', {})],
      {
        ...baza,
        pozycje: baza.pozycje.map((p) =>
          p.id === 'obiekt-komplet' ? { ...p, jednostka: 'kpl' as const } : p,
        ),
      },
      z(),
      null,
      DZIEN,
    );
    const id = k.pozycje.map((p) => p.pozycjaCennikaId);
    expect(id).toEqual(
      expect.arrayContaining(['posadzka-material', 'posadzka-robocizna', 'obiekt-komplet']),
    );
    expect(k.pozycje.find((p) => p.pozycjaCennikaId === 'obiekt-komplet')?.ilosc).toBe(1);
  });
  it('brak miary przedmiaru dla jednostki → ilość 0', () => {
    const k = kosztorys([przedm('okna', {})], baza, z(), null, DZIEN);
    expect(k.pozycje.every((p) => p.ilosc === 0 && p.nettoGr === 0)).toBe(true);
  });
});

describe('VAT: użytkownik → przepisy → brak', () => {
  const c = cennik();
  const wiersz = (
    costs: Partial<NonNullable<Projekt['costs']>> | undefined,
    vat: Zestaw | null,
    zVat = false,
  ) => {
    const cn: Cennik = {
      ...c,
      pozycje: [
        {
          ...(c.pozycje.find((p) => p.id === 'okna-material') as Cennik['pozycje'][0]),
          ceny: [
            {
              kwotaGr: 12_345,
              zawieraVat: zVat,
              region: 'PL',
              data: '2026-01-01',
              zrodlo: { rodzaj: 'poglądowa', opis: 'x' },
            },
          ],
        },
      ],
    };
    return kosztorys([przedm('okna', { sztuki: 1 })], cn, z(costs), vat, DZIEN);
  };
  it('stawka użytkownika wygrywa nad przepisami; netto + VAT = brutto', () => {
    const k = wiersz({ vatRates: { 'vat-podstawowa': 800 } }, zestawVat());
    expect(k.pozycje[0]?.stawka).toEqual({
      klucz: 'vat-podstawowa',
      bp: 800,
      zrodlo: 'uzytkownik',
    });
    expect(k.pozycje[0]).toMatchObject({ nettoGr: 12_345, vatGr: 988, bruttoGr: 13_333 });
    expect(k.niepelny).toBe(false);
  });
  it('bez stawki użytkownika — zweryfikowana reguła z przepisów', () => {
    const k = wiersz(undefined, zestawVat());
    expect(k.pozycje[0]?.stawka).toEqual({ klucz: 'vat-podstawowa', bp: 1234, zrodlo: 'przepisy' });
    expect(k.pozycje[0]?.vatGr).toBe(1523);
  });
  it('cena z VAT i znana stawka: netto + VAT = brutto co do grosza', () => {
    const k = wiersz({ vatRates: { 'vat-podstawowa': 2300 } }, null, true);
    const p = k.pozycje[0];
    expect(p?.bruttoGr).toBe(12_345);
    expect((p?.nettoGr ?? 0) + (p?.vatGr ?? 0)).toBe(12_345);
    expect(p?.nettoGr).toBe(10_037);
  });
  it('brak stawki (VAT.json bez wartości, brak zestawu): netto z ostrzeżeniem, kosztorys niepełny', () => {
    const vat = wczytajZestaw(vatDane);
    if (!vat.ok) throw new Error();
    for (const zestaw of [vat.wartosc, null]) {
      const k = wiersz(undefined, zestaw);
      expect(k.pozycje[0]).toMatchObject({ nettoGr: 12_345, vatGr: 0, bruttoGr: 12_345 });
      expect(k.pozycje[0]?.stawka.zrodlo).toBe('brak');
      expect(k.pozycje[0]?.ostrzezenia).toContain('Brak stawki VAT — pozycja w netto');
      expect(k.niepelny).toBe(true);
      expect(k.bezStawki).toHaveLength(1);
    }
    const zVat = wiersz(undefined, null, true);
    expect(zVat.pozycje[0]?.ostrzezenia[0]).toContain('Cena z VAT bez znanej stawki');
  });
});

describe('pozycje własne', () => {
  it('ilość × cena, stawka po vatKey, brak klucza → netto i „niepełny”', () => {
    const costs = {
      vatRates: { 'vat-obnizona-budownictwo': 500 },
      items: [
        {
          id: 'a',
          name: 'A',
          stageId: 'stan-zero',
          unit: 'm' as const,
          quantity: 2500,
          unitPrice: 101,
          includesVat: false,
          vatKey: 'vat-obnizona-budownictwo',
        },
        {
          id: 'b',
          name: 'B',
          stageId: 'dach',
          unit: 'szt' as const,
          quantity: 3,
          unitPrice: 50,
          includesVat: false,
        },
      ],
    };
    const k = kosztorys([], cennik(), z(costs), null, DZIEN);
    expect(k.pozycje[0]).toMatchObject({
      nettoGr: 253,
      vatGr: 13,
      bruttoGr: 266,
      rodzaj: 'wlasna',
    });
    expect(k.pozycje[1]).toMatchObject({ nettoGr: 150, vatGr: 0, bruttoGr: 150 });
    expect(k.bezStawki).toEqual(['wlasna/b']);
    expect(k.etapy.map((e) => e.etap)).toEqual(['stan-zero', 'dach']);
    expect(k.perElement['wlasna']?.nettoGr).toBe(403);
  });
});

describe('właściwości kosztorysu', () => {
  const itemArb = fc.record({
    q: fc.integer({ min: 0, max: 10 ** 8 }),
    unit: fc.constantFrom('m', 'm2', 'm3', 'szt', 'kpl' as const),
    cena: fc.integer({ min: 0, max: 10 ** 7 }),
    vat: fc.boolean(),
    st: fc.option(fc.integer({ min: 0, max: 10_000 }), { nil: undefined }),
  });
  it('sumy = sumy zaokrąglonych pozycji, netto + VAT = brutto, wszystko całkowite', () => {
    fc.assert(
      fc.property(fc.array(itemArb, { maxLength: 30 }), (lista) => {
        const costs = {
          vatRates: { 'vat-podstawowa': 2300 },
          items: lista.map((x, i) => ({
            id: `p-${i}`,
            name: 'P',
            stageId: i % 2 === 0 ? 'dach' : 'stan-zero',
            unit: x.unit,
            quantity: x.q,
            unitPrice: x.cena,
            includesVat: x.vat,
            ...(x.st === undefined ? {} : { vatKey: 'vat-podstawowa' }),
          })),
        };
        const k = kosztorys([], cennik(), z(costs), null, DZIEN);
        for (const p of k.pozycje) {
          for (const v of [p.nettoGr, p.vatGr, p.bruttoGr])
            expect(Number.isSafeInteger(v)).toBe(true);
          expect(p.nettoGr + p.vatGr).toBe(p.bruttoGr);
        }
        const s = (f: 'nettoGr' | 'vatGr' | 'bruttoGr') => k.pozycje.reduce((a, p) => a + p[f], 0);
        expect(k.razem).toEqual({
          nettoGr: s('nettoGr'),
          vatGr: s('vatGr'),
          bruttoGr: s('bruttoGr'),
        });
        expect(k.etapy.reduce((a, e) => a + e.bruttoGr, 0)).toBe(k.razem.bruttoGr);
      }),
    );
  });
  it('kwota powyżej 2⁵³ jest ograniczona z ostrzeżeniem (nie traci się cicho)', () => {
    const costs = {
      items: [
        {
          id: 'x',
          name: 'X',
          stageId: 'dach',
          unit: 'szt' as const,
          quantity: 10 ** 15,
          unitPrice: 10 ** 11,
          includesVat: false,
        },
      ],
    };
    const k = kosztorys([], cennik(), z(costs), null, DZIEN);
    expect(k.pozycje[0]?.nettoGr).toBe(Number.MAX_SAFE_INTEGER);
    expect(k.ostrzezenia.length + (k.pozycje[0]?.ostrzezenia.length ?? 0)).toBeGreaterThan(0);
  });
});
