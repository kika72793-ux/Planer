import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import bazaCenDane from '@dane/ceny/baza-cen.json';
import { schematZestawuMaterialow } from '@/koszty/materialy';
import type { PozycjaPrzedmiaru } from '@/koszty/przedmiar';
import { koszyki, listaZakupow, porownanie, type StawkiVat } from '@/koszty/zakupy';
import type { Projekt } from '@/projekt/schemat';
import {
  nazwaPlikuListyZakupow,
  stronyListyZakupow,
  zbudujPdfListyZakupow,
  type DaneListyZakupowPdf,
} from '@/widok2d/listaZakupowPdf';
import { kwotaPdf } from '@/widok2d/kosztorysPdf';
import { tekstPdf } from '../../e2e/tekstPdf';
import { KATALOG_WZORCOW, wczytajWzorzec } from '../koszty/pomocnicze';

// E18-02e: PDF listy zakupów wzorca ceny-dom — strony, sumy koszyków w tekście, polskie znaki,
// 500 pozycji bez ucięcia wiersza na granicy strony.

const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});
const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const STAWKI: StawkiVat = { 'vat-podstawowa': 1000 };
const USTAWIENIA = { dniAktualnosci: bazaCenDane.dniAktualnosci };

const wejscie = czytaj('ceny-dom.zakupy-wejscie.json') as {
  pozycje: { element: string; miary: Record<string, number> }[];
  purchases: Record<string, unknown>;
};
const zestaw = schematZestawuMaterialow.parse(czytaj('ceny-dom.materialy-fikcyjne.json'));
const costs = wczytajWzorzec('ceny-dom').costs as NonNullable<Projekt['costs']>;
const projekt: Pick<Projekt, 'costs'> = {
  costs: { ...costs, purchases: wejscie.purchases as never },
};
const pozycje = wejscie.pozycje.map((p, i): PozycjaPrzedmiaru => ({
  klucz: `o/${p.element}/${i}`,
  element: p.element as PozycjaPrzedmiaru['element'],
  obiektId: 'o',
  dopasowanie: {},
  miary: p.miary,
  opis: '',
  ostrzezenia: [],
}));
const oczekiwane = (
  czytaj('ceny-dom.zakupy-oczekiwane.json') as {
    scenariusze: {
      nazwa: string;
      koszyki: Record<string, { koszyki: { suma: string }[]; sumaDoKupienia: string }>;
    }[];
  }
).scenariusze.find((s) => s.nazwa === 'swieze')?.koszyki['najtaniej'];

function dane(p: Pick<Projekt, 'costs'> = projekt, lista = listaZakupow(pozycje, zestaw, p)) {
  const por = porownanie(lista, p, STAWKI, '2026-06-01', USTAWIENIA);
  return {
    lista,
    wynik: koszyki(por, p, 'najtaniej', STAWKI),
    projekt: p,
    nazwaProjektu: 'Dom żółć',
    data: '2026-06-01',
  } satisfies DaneListyZakupowPdf;
}

const teksty = (strony: ReturnType<typeof stronyListyZakupow>) =>
  strony.map((s) => s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : [])).join('\n'));

describe('PDF listy zakupów: wzorzec ceny-dom', () => {
  it('liczba stron = zestawienie + po jednej na koszyk; PDF ma tyle samo stron', async () => {
    const d = dane();
    expect(oczekiwane?.koszyki).toHaveLength(3);
    const strony = stronyListyZakupow(d);
    expect(strony).toHaveLength(1 + 3);
    const { bajty, nazwaPliku } = await zbudujPdfListyZakupow(d, czcionki());
    expect((await PDFDocument.load(bajty)).getPageCount()).toBe(4);
    expect(nazwaPliku).toBe(nazwaPlikuListyZakupow(d));
    expect(nazwaPliku).toBe('lista-zakupow-Dom_zolc-2026-06-01.pdf');
  });

  it('tekst wyciągnięty z PDF: sumy koszyków, suma do kupienia, zastrzeżenie, polskie znaki', async () => {
    const d = dane();
    const { bajty } = await zbudujPdfListyZakupow(d, czcionki());
    const t = (await tekstPdf(Buffer.from(bajty))).replace(/\u00a0/g, ' ');
    for (const k of oczekiwane?.koszyki ?? []) expect(t).toContain(kwotaPdf(BigInt(k.suma)));
    expect(t).toContain(kwotaPdf(BigInt(oczekiwane?.sumaDoKupienia ?? '0')));
    expect(t).toContain('sprawdź w sklepie przed zakupem');
    expect(t).toContain('Dom żółć');
    expect(t).toContain('Materiały bez ceny');
    expect(t).toContain('Kupione (poza koszykami)');
    expect(t).not.toContain('?');
    for (const kosz of d.wynik.koszyki) {
      for (const p of kosz.pozycje) {
        expect(t).toContain(kwotaPdf(p.wartoscGr));
        expect(t).toContain(`notowanie z dnia`);
      }
    }
  });

  it('strona koszyka: nazwa sklepu, pole „kupione” przy każdej pozycji, dostawa', () => {
    const d = dane();
    const strony = stronyListyZakupow(d);
    const t = teksty(strony);
    expect(t[2]).toContain('Sklep: Hurtownia');
    for (const [i, kosz] of d.wynik.koszyki.entries()) {
      const pola = strony[i + 1]?.prymitywy.filter((p) => p.rodzaj === 'wielokat') ?? [];
      expect(pola).toHaveLength(kosz.pozycje.length);
    }
    expect(t[2]).toContain('Dostawa');
  });
});

describe('PDF listy zakupów: 500 pozycji', () => {
  it('żaden wiersz nie wychodzi poza dolny margines ani nie jest dzielony między strony', () => {
    const baza = costs.shops?.[0]?.id ?? 'sklep-a';
    const ids = Array.from({ length: 500 }, (_, i) => `mat-${i}`);
    const materialy = {
      ...zestaw,
      materialy: ids.map((id, i) => ({
        ...(zestaw.materialy[0] as (typeof zestaw.materialy)[number]),
        id,
        nazwa: `Materiał testowy numer ${i} z dłuższą nazwą, która się zawija w kolumnie nazwy pozycji`,
        zrodla: [],
      })),
    };
    const lista = listaZakupow([], materialy, {
      costs: {
        ...costs,
        purchases: Object.fromEntries(ids.map((id) => [id, { quantity: 3 }])),
      },
    });
    const wynikPor = porownanie(lista, { costs }, STAWKI, '2026-06-01', USTAWIENIA);
    expect(wynikPor).toHaveLength(500);
    const notowania = ids.map((id, i) => ({
      id: `n-${i}`,
      target: { kind: 'material' as const, id },
      shopId: baza,
      amount: 1000 + i,
      includesVat: true,
      unit: 'szt' as const,
      date: '2026-05-30',
      source: { kind: 'shelf' as const, note: 'regał' },
    }));
    const p = { costs: { ...costs, quotes: notowania, purchases: {} } };
    const lista2 = lista.map((x) => ({
      ...x,
      jednostka: 'szt' as const,
      stawkaVat: 'vat-podstawowa',
    }));
    const por = porownanie(lista2, p, STAWKI, '2026-06-01', USTAWIENIA);
    const wynik = koszyki(por, p, 'jeden-sklep', STAWKI);
    const strony = stronyListyZakupow({ lista: lista2, wynik, projekt: p, data: '2026-06-01' });
    expect(strony.length).toBeGreaterThan(10);
    const tekst = teksty(strony).join('\n');
    for (let i = 0; i < 500; i++) expect(tekst).toContain(`numer ${i} `);
    for (const s of strony) {
      for (const pr of s.prymitywy) {
        if (pr.rodzaj === 'tekst')
          expect(pr.pozycja[1], pr.tekst).toBeLessThanOrEqual(210 - 10 + 2);
      }
    }
  });
});
