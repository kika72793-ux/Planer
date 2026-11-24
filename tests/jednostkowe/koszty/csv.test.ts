import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { budzet } from '@/koszty/budzet';
import { schematCennika } from '@/koszty/cennik';
import {
  BOM,
  budzetCsv,
  iloscCsv,
  kosztorysCsv,
  kwotaCsv,
  liczba,
  procentCsv,
  wydatkiCsv,
  zabezpieczKomorke,
  zapiszCsv,
  type Komorka,
} from '@/koszty/csv';
import { kosztorys, type GrupaWariantow } from '@/koszty/kosztorys';
import { wczytajProces } from '@/budowa/proces';
import { przedmiar } from '@/koszty/przedmiar';
import type { Projekt } from '@/projekt/schemat';
import { KATALOG_WZORCOW, katalogMebli, wczytajWzorzec, ZALOZENIA } from './pomocnicze';

const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const bajty = (n: string) => readFileSync(`${KATALOG_WZORCOW}${n}`);

/** Prosty parser RFC 4180 z separatorem `;` (BOM obcięty): wiersze komórek. */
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
  expect(pole === '' && wiersz.length === 0).toBe(true); // ostatni wiersz kończy się CRLF
  return wiersze;
}

const doTekstu = (k: Komorka) => (typeof k === 'string' ? zabezpieczKomorke(k) : k.liczba);
const grosze = (t: string) => {
  const [c = '', u = ''] = t.split(',');
  return (c.startsWith('-') ? -1 : 1) * (Math.abs(Number(c)) * 100 + Number(u.padEnd(2, '0')));
};

// E17-06 (W3): wzorzec liczony z katalogiem mebli `dane/meble/katalog.json`, jak w aplikacji
// (wcześniej bez katalogu — 5 wierszy mebli miało uwagę „Brak katalogu mebli…”).
describe('CSV wzorca kosztorys-dom = ręczne pliki .csv bajt w bajt', async () => {
  const projekt = wczytajWzorzec('kosztorys-dom');
  const grupy = (czytaj('kosztorys-dom.warianty-fikcyjne.json') as { grupy: GrupaWariantow[] })
    .grupy;
  const cennik = schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
  const katalog = await katalogMebli();
  const k = kosztorys(przedmiar(projekt, katalog, ZALOZENIA), cennik, projekt, null, '2035-01-01', {
    warianty: grupy,
  });

  it('kosztorys', () => {
    expect(Buffer.from(kosztorysCsv(k), 'utf8').equals(bajty('kosztorys-dom.kosztorys.csv'))).toBe(
      true,
    );
  });
  it('wydatki', () => {
    expect(
      Buffer.from(wydatkiCsv(projekt), 'utf8').equals(bajty('kosztorys-dom.wydatki.csv')),
    ).toBe(true);
  });
  it('budżet', async () => {
    const proces = await wczytajProces(async () =>
      JSON.parse(
        readFileSync(new URL('../../../dane/budowa/proces.json', import.meta.url), 'utf8'),
      ),
    );
    if (!proces.ok) throw new Error();
    const { harmonogram } = await import('@/budowa/harmonogram');
    const b = budzet(
      k,
      projekt,
      proces.wartosc,
      harmonogram(proces.wartosc, projekt, '2027-09-01'),
    );
    expect(Buffer.from(budzetCsv(b), 'utf8').equals(bajty('kosztorys-dom.budzet.csv'))).toBe(true);
  });
  it('plik zaczyna się od BOM, wiersze kończą CRLF, suma kolumny „Brutto” = suma kosztorysu', () => {
    const tekst = kosztorysCsv(k);
    expect(tekst.charCodeAt(0)).toBe(0xfeff);
    expect(tekst.endsWith('\r\n')).toBe(true);
    expect(tekst.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    const [naglowek, ...dane] = parsuj(tekst);
    const kol = (naglowek ?? []).indexOf('Brutto (zł)');
    const suma = (n: string) =>
      dane.reduce((s, w) => s + grosze(w[(naglowek ?? []).indexOf(n)] ?? ''), 0);
    expect(dane.reduce((s, w) => s + grosze(w[kol] ?? ''), 0)).toBe(k.razem.bruttoGr);
    expect(suma('Netto (zł)')).toBe(k.razem.nettoGr);
    expect(suma('VAT (zł)')).toBe(k.razem.vatGr);
    expect(dane).toHaveLength(k.pozycje.length);
  });
  it('bez katalogu mebli wiersze mebli mają uwagę, a kwoty są te same', () => {
    const bez = kosztorys(
      przedmiar(projekt, null, ZALOZENIA),
      cennik,
      projekt,
      null,
      '2035-01-01',
      {
        warianty: grupy,
      },
    );
    const uwagi = parsuj(kosztorysCsv(bez))
      .filter((w) => w[1] === 'mebel')
      .map((w) => w[15]);
    expect(uwagi).toEqual(
      Array(5).fill('Brak katalogu mebli — dopasowanie tylko po identyfikatorze'),
    );
    expect(bez.razem).toEqual(k.razem);
    expect(
      parsuj(kosztorysCsv(k))
        .filter((w) => w[1] === 'mebel')
        .map((w) => w[15]),
    ).toEqual(Array(5).fill(''));
  });
  it('nazwy etapów z opcji zastępują id', () => {
    const tekst = kosztorysCsv(k, { nazwyEtapow: { 'stan-zero': 'Stan zero' } });
    expect(tekst).toContain('\r\nStan zero;fundament;');
  });
});

describe('ochrona przed formułami', () => {
  it("opis „=SUMA(A1)” wychodzi jako „'=SUMA(A1)”", () => {
    const projekt = wczytajWzorzec('kosztorys-dom');
    const p: Projekt = structuredClone(projekt);
    const costs = p.costs;
    if (!costs) throw new Error();
    costs.items = [
      {
        id: 'f',
        name: '=SUMA(A1)',
        stageId: 'dach',
        unit: 'szt',
        quantity: 1,
        unitPrice: 100,
        includesVat: false,
      },
    ];
    const k = kosztorys(
      [],
      schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json')),
      p,
      null,
      '2035-01-01',
    );
    expect(parsuj(kosztorysCsv(k))[1]?.[2]).toBe("'=SUMA(A1)");
  });
  it.each(['=1+1', '+1', '-1', '@x', '\tx', '\rx'])('komórka %j dostaje prefiks', (t) => {
    expect(zabezpieczKomorke(t)).toBe(`'${t}`);
  });
  it.each(['＝1+1', '＋1', '－1', '＠x'])(
    'komórka %j (pełna szerokość) dostaje prefiks (D5)',
    (t) => {
      expect(zabezpieczKomorke(t)).toBe(`'${t}`);
      expect(zapiszCsv([[t]])).toBe(`${BOM}'${t}\r\n`);
    },
  );
  it.each(['x=1', "'=x", '', ' =x', 'abc', 'x＝1'])('komórka %j bez prefiksu', (t) => {
    expect(zabezpieczKomorke(t)).toBe(t);
  });
  it('ujemna liczba nie dostaje prefiksu, ujemny tekst — tak', () => {
    expect(zapiszCsv([[liczba('-12,50'), '-12,50']])).toBe(`${BOM}-12,50;'-12,50\r\n`);
  });
});

describe('format komórek', () => {
  it('kwoty, procenty, ilości', () => {
    expect(kwotaCsv(123_456)).toBe('1234,56');
    expect(kwotaCsv(5)).toBe('0,05');
    expect(kwotaCsv(-250)).toBe('-2,50');
    expect(kwotaCsv(10n ** 17n)).toBe('1000000000000000,00');
    expect(procentCsv(1250)).toBe('12,50');
    expect(procentCsv(5)).toBe('0,05');
    expect(iloscCsv(12_345_678, 'm2')).toBe('12,34');
    expect(iloscCsv(999, 'm')).toBe('0,99');
    expect(iloscCsv(2_500_000_000, 'm3')).toBe('2,50');
    expect(iloscCsv(7, 'szt')).toBe('7');
    expect(iloscCsv(1, 'kpl')).toBe('1');
  });
  it('cudzysłowy, nowe linie i polskie znaki', () => {
    const t = zapiszCsv([['a;b', 'c"d', 'e\nf', 'zażółć gęślą jaźń', 'g\r\nh']]);
    expect(t).toBe(`${BOM}"a;b";"c""d";"e\nf";zażółć gęślą jaźń;"g\r\nh"\r\n`);
    expect(parsuj(t)).toEqual([['a;b', 'c"d', 'e\nf', 'zażółć gęślą jaźń', 'g\r\nh']]);
  });
  it('pusty zestaw wierszy to sam BOM', () => {
    expect(zapiszCsv([])).toBe(BOM);
  });
});

describe('właściwości: parsowanie eksportu odtwarza dane', () => {
  const znaki = fc.constantFrom(...'ab zażółć;"\n\r\t=+-@\'1,.'.split(''));
  const tekst = fc.array(znaki, { maxLength: 12 }).map((a) => a.join(''));
  it('dowolne komórki tekstowe i liczbowe', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.array(
            fc.oneof(
              tekst,
              fc
                .integer({ min: -1_000_000_000, max: 1_000_000_000 })
                .map((n) => liczba(kwotaCsv(n))),
            ),
            { minLength: 1, maxLength: 6 },
          ),
          { maxLength: 8 },
        ),
        (wiersze) => {
          expect(parsuj(zapiszCsv(wiersze))).toEqual(wiersze.map((w) => w.map(doTekstu)));
        },
      ),
    );
  });
  it('wydatki z dowolnym opisem i płatnikiem', () => {
    fc.assert(
      fc.property(
        tekst.filter((t) => t.trim() !== ''),
        tekst,
        (opis, platnik) => {
          const costs = wczytajWzorzec('kosztorys-dom').costs;
          if (!costs) throw new Error();
          const proj = {
            costs: {
              ...costs,
              expenses: [
                {
                  id: 'w',
                  date: '2035-01-01',
                  stageId: 'dach',
                  kind: 'refund' as const,
                  amount: 12_345,
                  includesVat: false,
                  description: opis,
                  payee: platnik,
                  document: { kind: 'invoice' as const, number: platnik },
                  photos: ['z-1', 'z-2'],
                },
              ],
            },
          };
          const [, w] = parsuj(wydatkiCsv(proj));
          expect(w?.slice(3, 9)).toEqual([
            'zwrot',
            zabezpieczKomorke(opis),
            zabezpieczKomorke(platnik),
            'faktura',
            zabezpieczKomorke(platnik),
            '123,45',
          ]);
          expect(w?.[12]).toBe('2');
        },
      ),
    );
  });
});

describe('wydatkiCsv i budzetCsv: przypadki brzegowe', () => {
  it('bez costs: tylko nagłówek', () => {
    expect(parsuj(wydatkiCsv({}))).toHaveLength(1);
  });
  it('budżet: etap bez planu i dokładna nazwa etapu', async () => {
    const proces = await wczytajProces(async () =>
      JSON.parse(
        readFileSync(new URL('../../../dane/budowa/proces.json', import.meta.url), 'utf8'),
      ),
    );
    if (!proces.ok) throw new Error();
    const proj = {
      costs: {
        priceSetId: 'x',
        region: 'PL' as const,
        prices: {},
        vatRates: {},
        variants: {},
        budget: {},
        items: [],
        expenses: [
          {
            id: 'a',
            date: '2035-01-01',
            stageId: 'dach',
            kind: 'expense' as const,
            amount: 100,
            includesVat: true,
            description: 'x',
            photos: [],
          },
        ],
      },
    };
    const k = kosztorys(
      [],
      schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json')),
      proj,
      null,
      '2035-01-01',
    );
    const b = budzet(k, proj, proces.wartosc);
    const w = parsuj(budzetCsv(b, { nazwyEtapow: { dach: 'Dach' } }));
    expect(w[1]).toEqual(['Dach', '', '', '1,00', '', '', 'nie wiadomo']);
  });
});
