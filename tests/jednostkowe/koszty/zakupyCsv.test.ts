import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import bazaCenDane from '@dane/ceny/baza-cen.json';
import { BOM, notowaniaCsv, porownanieCsv, zabezpieczKomorke, zakupyCsv } from '@/koszty/csv';
import { schematZestawuMaterialow } from '@/koszty/materialy';
import type { PozycjaPrzedmiaru } from '@/koszty/przedmiar';
import {
  koszyki,
  listaZakupow,
  porownanie,
  type StawkiVat,
  type TrybKoszyka,
} from '@/koszty/zakupy';
import type { Projekt } from '@/projekt/schemat';
import { KATALOG_WZORCOW, wczytajWzorzec } from './pomocnicze';

const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const bajty = (n: string) => readFileSync(`${KATALOG_WZORCOW}${n}`);
const USTAWIENIA = { dniAktualnosci: bazaCenDane.dniAktualnosci };
const STAWKI: StawkiVat = { 'vat-podstawowa': 1000 };

/** Parser RFC 4180 z separatorem `;` (BOM obcięty) — niezależny od zapisu. */
function parsuj(tekst: string): string[][] {
  expect(tekst.startsWith(BOM)).toBe(true);
  const t = tekst.slice(1);
  const wiersze: string[][] = [];
  let wiersz: string[] = [];
  let pole = '';
  let wCudzyslowie = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i] as string;
    if (wCudzyslowie) {
      if (c === '"' && t[i + 1] === '"') {
        pole += '"';
        i++;
      } else if (c === '"') wCudzyslowie = false;
      else pole += c;
    } else if (c === '"') wCudzyslowie = true;
    else if (c === ';') {
      wiersz.push(pole);
      pole = '';
    } else if (c === '\r' && t[i + 1] === '\n') {
      wiersz.push(pole);
      wiersze.push(wiersz);
      wiersz = [];
      pole = '';
      i++;
    } else pole += c;
  }
  expect(wCudzyslowie).toBe(false);
  expect(pole === '' && wiersz.length === 0).toBe(true);
  return wiersze;
}
const grosze = (t: string) => {
  const [c = '', u = ''] = t.split(',');
  return Number(c) * 100 + Number(u.padEnd(2, '0'));
};

interface Wejscie {
  pozycje: { element: string; miary: Record<string, number> }[];
  purchases: Record<string, unknown>;
}
const wejscie = czytaj('ceny-dom.zakupy-wejscie.json') as Wejscie;
const zestaw = schematZestawuMaterialow.parse(czytaj('ceny-dom.materialy-fikcyjne.json'));
const dom = wczytajWzorzec('ceny-dom');
const costsDom = dom.costs as NonNullable<Projekt['costs']>;
const pozycje = wejscie.pozycje.map((p, i): PozycjaPrzedmiaru => ({
  klucz: `o/${p.element}/${i}`,
  element: p.element as PozycjaPrzedmiaru['element'],
  obiektId: 'o',
  dopasowanie: {},
  miary: p.miary,
  opis: '',
  ostrzezenia: [],
}));
const zakupyProjekt = (costs: NonNullable<Projekt['costs']>): Pick<Projekt, 'costs'> => ({
  costs: { ...costs, purchases: wejscie.purchases as never },
});
const wzorzec = zakupyProjekt(costsDom);

function zWzorca(dzien: string) {
  const lista = listaZakupow(pozycje, zestaw, wzorzec);
  const por = porownanie(lista, wzorzec, STAWKI, dzien, USTAWIENIA);
  return { lista, por };
}

describe('CSV listy zakupów wzorca ceny-dom = ręczne pliki .csv bajt w bajt', () => {
  it('lista zakupów (swieze, najtaniej)', () => {
    const { lista, por } = zWzorca('2026-06-01');
    const k = koszyki(por, wzorzec, 'najtaniej', STAWKI);
    expect(
      Buffer.from(zakupyCsv(lista, k, wzorzec), 'utf8').equals(bajty('ceny-dom.zakupy.csv')),
    ).toBe(true);
  });
  it('porównanie (stare-bez)', () => {
    const { por } = zWzorca('2026-08-01');
    expect(
      Buffer.from(porownanieCsv(por, wzorzec), 'utf8').equals(bajty('ceny-dom.porownanie.csv')),
    ).toBe(true);
  });
  it('notowania (historia cen)', () => {
    const csv = notowaniaCsv(wzorzec, { cennik: null, materialy: zestaw });
    expect(Buffer.from(csv, 'utf8').equals(bajty('ceny-dom.notowania.csv'))).toBe(true);
    expect(parsuj(csv)).toHaveLength((costsDom.quotes ?? []).length + 1);
  });

  for (const tryb of ['najtaniej', 'reczny'] as TrybKoszyka[]) {
    it(`suma kolumny „Wartość (zł)” = suma „do kupienia” (${tryb})`, () => {
      const { lista, por } = zWzorca('2026-06-01');
      const k = koszyki(por, wzorzec, tryb, STAWKI);
      const [naglowek, ...dane] = parsuj(zakupyCsv(lista, k, wzorzec));
      const kol = (naglowek ?? []).indexOf('Wartość (zł)');
      const suma = dane.reduce((s, w) => s + grosze(w[kol] ?? ''), 0);
      expect(BigInt(suma)).toBe(k.sumaDoKupieniaGr);
    });
  }
  it('plik: BOM, CRLF po każdym wierszu', () => {
    const { lista, por } = zWzorca('2026-06-01');
    const t = zakupyCsv(lista, koszyki(por, wzorzec, 'reczny', STAWKI), wzorzec);
    expect(t.charCodeAt(0)).toBe(0xfeff);
    expect(t.endsWith('\r\n')).toBe(true);
    expect(t.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
  });
});

const wstrzykniecie = (costs: NonNullable<Projekt['costs']>) => ({
  ...costs,
  shops: (costs.shops ?? []).map((s, i) => (i === 0 ? { ...s, name: '=HYPERLINK("x")' } : s)),
  quotes: (costs.quotes ?? []).map((n) => (n.id === 'notow-035' ? { ...n, product: '@SUMA' } : n)),
});

describe('CSV listy zakupów — ochrona przed formułami', () => {
  it('nazwa sklepu =HYPERLINK i produkt @SUMA wychodzą z prefiksem apostrofu', () => {
    const projekt = zakupyProjekt(wstrzykniecie(costsDom));
    const lista = listaZakupow(pozycje, zestaw, projekt);
    const por = porownanie(lista, projekt, STAWKI, '2026-06-01', USTAWIENIA);
    const k = koszyki(por, projekt, 'najtaniej', STAWKI);
    const sklep = `'=HYPERLINK("x")`;
    const zakupy = parsuj(zakupyCsv(lista, k, projekt));
    expect(zakupy.some((w) => w[3] === sklep)).toBe(true);
    expect(zakupy.some((w) => w[3]?.startsWith('='))).toBe(false);
    expect(parsuj(porownanieCsv(por, projekt))[0]).toContain(`${sklep} — cena brutto (zł)`);
    const notowania = parsuj(notowaniaCsv(projekt, { cennik: null, materialy: zestaw }));
    expect(notowania.some((w) => w[2] === sklep)).toBe(true);
    expect(notowania.some((w) => w[9] === "'@SUMA")).toBe(true);
    expect(notowania.some((w) => w[9] === '@SUMA')).toBe(false);
  });

  it('właściwość: parser RFC 4180 odtwarza komórki tekstowe (sklep, produkt, uwaga)', () => {
    const tekst = fc.string({
      unit: fc.constantFrom('a', 'Z', ' ', ';', '"', '\r', '\n', '=', '+', '-', '@', '\t', 'ł'),
    });
    fc.assert(
      fc.property(tekst, tekst, tekst, (nazwa, produkt, uwaga) => {
        const costs = {
          ...costsDom,
          shops: [{ id: 'x', name: nazwa, region: '14', kind: 'store' }],
          quotes: [
            {
              id: 'n1',
              target: { kind: 'material', id: 'cegla-scienna' },
              shopId: 'x',
              amount: 150,
              includesVat: true,
              unit: 'szt',
              date: '2026-05-01',
              source: { kind: 'other', note: uwaga },
              product: produkt,
            },
          ],
        } as unknown as NonNullable<Projekt['costs']>;
        const projekt = zakupyProjekt(costs);
        const w = parsuj(notowaniaCsv(projekt, { cennik: null, materialy: zestaw }));
        expect(w).toHaveLength(2);
        expect(w[1]?.[2]).toBe(zabezpieczKomorke(nazwa));
        expect(w[1]?.[8]).toBe(zabezpieczKomorke(uwaga));
        expect(w[1]?.[9]).toBe(zabezpieczKomorke(produkt));
        const lista = listaZakupow(pozycje, zestaw, projekt);
        const por = porownanie(lista, projekt, STAWKI, '2026-06-01', USTAWIENIA);
        expect(parsuj(porownanieCsv(por, projekt))[0]?.[3]).toBe(
          zabezpieczKomorke(`${nazwa} — cena brutto (zł)`),
        );
      }),
    );
  });
});
