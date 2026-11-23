import { readFileSync } from 'node:fs';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { harmonogram } from '@/budowa/harmonogram';
import { wczytajProces } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import { schematCennika } from '@/koszty/cennik';
import { kosztorys, type GrupaWariantow, type Kosztorys } from '@/koszty/kosztorys';
import { formatujKwote } from '@/koszty/kwoty';
import { przedmiar } from '@/koszty/przedmiar';
import {
  kwotaPdf,
  nazwaPlikuKosztorysu,
  stronyKosztorysu,
  zbudujPdfKosztorysu,
  type DaneKosztorysuPdf,
} from '@/widok2d/kosztorysPdf';
import { KATALOG_WZORCOW, wczytajWzorzec, ZALOZENIA } from '../koszty/pomocnicze';

// E17-05b: PDF kosztorysu wzorca kosztorys-dom — strony, sumy w treści, polskie znaki.

const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});
const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const NBSP = /\u00a0/g;

const projekt = wczytajWzorzec('kosztorys-dom');
const cennik = schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
const grupy = (czytaj('kosztorys-dom.warianty-fikcyjne.json') as { grupy: GrupaWariantow[] }).grupy;
const k: Kosztorys = kosztorys(
  przedmiar(projekt, null, ZALOZENIA),
  cennik,
  projekt,
  null,
  '2027-03-01',
  {
    warianty: grupy,
  },
);
const oczekiwany = czytaj('kosztorys-dom.kosztorys.json') as {
  etapy: Record<string, { nettoGr: number; vatGr: number; bruttoGr: number }>;
  razem: { nettoGr: number; vatGr: number; bruttoGr: number };
};

async function dane(): Promise<DaneKosztorysuPdf> {
  const proces = await wczytajProces(async () =>
    JSON.parse(readFileSync(new URL('../../../dane/budowa/proces.json', import.meta.url), 'utf8')),
  );
  if (!proces.ok) throw new Error('proces');
  return {
    kosztorys: k,
    budzet: budzet(k, projekt, proces.wartosc, harmonogram(proces.wartosc, projekt, '2027-09-01')),
    nazwyEtapow: Object.fromEntries(proces.wartosc.etapy.map((e) => [e.id, e.nazwa])),
    nazwaProjektu: 'Dom żółć',
    data: '2027-09-01',
  };
}

/** Szesnastkowy UTF-16BE (jak w ToUnicode) → tekst. */
const utf16 = (hex: string): string =>
  (hex.match(/.{4}/g) ?? []).map((c) => String.fromCharCode(parseInt(c, 16))).join('');

/** Tekst strony z PDF: strumienie treści + mapy ToUnicode osadzonych czcionek (pdf-lib). */
async function tekstyStron(bajty: Uint8Array): Promise<string[]> {
  const dok = await PDFDocument.load(bajty);
  const strumien = (o: unknown): string => {
    const r = o instanceof PDFRef ? dok.context.lookup(o) : o;
    return r instanceof PDFRawStream
      ? Buffer.from(decodePDFRawStream(r).decode()).toString('latin1')
      : '';
  };
  return dok.getPages().map((strona) => {
    const zasoby = strona.node.Resources();
    const fonty = zasoby?.lookup(PDFName.of('Font'), PDFDict);
    const mapy = new Map<string, Map<number, string>>();
    for (const [nazwa, ref] of fonty?.entries() ?? []) {
      const font = dok.context.lookup(ref, PDFDict);
      const cmap = strumien(font.get(PDFName.of('ToUnicode')));
      const m = new Map<number, string>();
      for (const [, blok] of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
        for (const [, g, u] of (blok ?? '').matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) {
          m.set(parseInt(g ?? '', 16), utf16(u ?? ''));
        }
      }
      for (const [, blok] of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
        for (const [, a, b, u] of (blok ?? '').matchAll(
          /<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi,
        )) {
          for (let g = parseInt(a ?? '', 16); g <= parseInt(b ?? '', 16); g++) {
            m.set(g, String.fromCharCode(parseInt(u ?? '', 16) + g - parseInt(a ?? '', 16)));
          }
        }
      }
      mapy.set(nazwa.decodeText(), m);
    }
    const tresc = strona.node.Contents();
    const strumienie = tresc instanceof PDFArray ? tresc.asArray() : [tresc];
    const kod = strumienie.map(strumien).join('\n');
    let wynik = '';
    let biezacy = new Map<number, string>();
    for (const [, font, hex] of Array.from(kod.matchAll(/\/(\S+) [\d.]+ Tf|<([0-9a-f]+)> Tj/gi))) {
      if (font !== undefined) biezacy = mapy.get(font) ?? new Map();
      else if (hex !== undefined) {
        for (let i = 0; i < hex.length; i += 4) {
          wynik += biezacy.get(parseInt(hex.slice(i, i + 4), 16)) ?? '?';
        }
      }
    }
    return wynik;
  });
}

const teksty = (strony: ReturnType<typeof stronyKosztorysu>) =>
  strony.map((s) => s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : [])).join('\n'));

describe('PDF kosztorysu: układ stron', () => {
  it('strona tytułowa: data, zastrzeżenie, „niepełny”, plakietki cen, sumy etapów i brutto', async () => {
    const d = await dane();
    const t = teksty(stronyKosztorysu(d))[0] ?? '';
    expect(t).toContain('Kosztorys uproszczony');
    expect(t).toContain('Data wydruku: 2027-09-01');
    expect(t).toContain('Szacunek poglądowy');
    expect(t).toContain('niepełny');
    expect(t).toContain('Kosztorys niepełny: 1 pozycja bez stawki VAT');
    expect(t).toContain(kwotaPdf(oczekiwany.razem.bruttoGr));
    expect(t).toContain(kwotaPdf(oczekiwany.razem.nettoGr));
    expect(t).toContain(kwotaPdf(oczekiwany.razem.vatGr));
    for (const e of Object.values(oczekiwany.etapy)) {
      expect(t).toContain(kwotaPdf(e.bruttoGr));
      expect(t).toContain(kwotaPdf(e.nettoGr));
    }
  });

  it('każda pozycja i jej kwota brutto są w treści; nazwy etapów zamiast id', async () => {
    const d = await dane();
    const wszystko = teksty(stronyKosztorysu(d)).join('\n');
    for (const p of k.pozycje) {
      expect(wszystko).toContain(kwotaPdf(p.bruttoGr));
    }
    expect(wszystko).not.toMatch(/Etap: stan-zero/);
    expect(wszystko).toContain('Budżet i wydatki');
    expect(wszystko).toContain('Źródła cen');
    expect(wszystko).toContain(kwotaPdf(d.budzet?.razem.wydatkiGr ?? 0));
  });

  it('plakietka ceny przykładowej tylko przy cenie z rodzajem „poglądowa”', async () => {
    const d = await dane();
    const wszystko = teksty(stronyKosztorysu(d)).join('\n');
    const przykladowe = k.pozycje.filter((p) => p.cena?.rodzajZrodla === 'poglądowa').length;
    const plakietki = wszystko.split('cena przykładowa').length - 1;
    // Plakietka przy każdej takiej pozycji + wpisy w źródłach cen i na stronie tytułowej.
    expect(plakietki >= przykladowe).toBe(true);
    if (przykladowe === 0) expect(wszystko).not.toContain('cena przykładowa');
    const inny: DaneKosztorysuPdf = {
      ...d,
      kosztorys: {
        ...k,
        pozycje: k.pozycje.map((p) =>
          p.cena ? { ...p, cena: { ...p.cena, rodzajZrodla: 'poglądowa' as const } } : p,
        ),
      },
    };
    const t = teksty(stronyKosztorysu(inny)).join('\n');
    expect(t).toContain('ceny przykładowe');
    expect(t.split('cena przykładowa').length - 1).toBeGreaterThanOrEqual(k.pozycje.length);
  });

  it('kosztorys pełny: bez „niepełny”; bez budżetu: bez sekcji budżetu', async () => {
    const d = await dane();
    const pelny = {
      ...d,
      budzet: null,
      kosztorys: { ...k, niepelny: false, bezCeny: [], bezStawki: [] },
    };
    const t = teksty(stronyKosztorysu(pelny)).join('\n');
    expect(t).not.toContain('Kosztorys niepełny');
    expect(t).not.toContain('Budżet i wydatki');
  });

  it('żaden tekst nie wychodzi poza marginesy strony; wszystkie strony A4 poziomo', async () => {
    const strony = stronyKosztorysu(await dane());
    for (const s of strony) {
      expect([s.szerokosc, s.wysokosc]).toEqual([297, 210]);
      for (const p of s.prymitywy) {
        if (p.rodzaj !== 'tekst') continue;
        expect(p.pozycja[0], p.tekst).toBeGreaterThanOrEqual(10);
        expect(p.pozycja[0], p.tekst).toBeLessThan(287);
        expect(p.pozycja[1], p.tekst).toBeLessThanOrEqual(210 - 10 + 2);
      }
    }
  });

  it('300 pozycji: żaden wiersz nie jest ucięty na granicy strony, kwoty zachowane', async () => {
    const d = await dane();
    const wzor = k.pozycje.find((p) => p.cena !== null);
    if (!wzor) throw new Error('brak pozycji');
    const pozycje = Array.from({ length: 300 }, (_, i) => ({
      ...wzor,
      klucz: `p${i}`,
      nazwa: `Pozycja numer ${i} z długą nazwą, która zawija się na kilka wierszy tabeli kosztorysu`,
      nettoGr: 100_000 + i,
      vatGr: 8_000 + i,
      bruttoGr: 108_000 + 2 * i,
      etap: i % 2 === 0 ? 'dach' : 'wykonczenie',
    }));
    const strony = stronyKosztorysu({
      ...d,
      budzet: null,
      kosztorys: {
        ...k,
        pozycje,
        etapy: [
          { etap: 'dach', pozycji: 150, nettoGr: 1, vatGr: 1, bruttoGr: 1 },
          { etap: 'wykonczenie', pozycji: 150, nettoGr: 1, vatGr: 1, bruttoGr: 1 },
        ],
        bezCeny: [],
        bezStawki: [],
        ostrzezenia: [],
      },
    });
    expect(strony.length).toBeGreaterThan(10);
    const wszystko = teksty(strony).join('\n');
    for (let i = 0; i < 300; i++) {
      expect(wszystko).toContain(kwotaPdf(108_000 + 2 * i));
      expect(wszystko).toContain(`Pozycja numer ${i} z`);
    }
    // Wiersz (nazwa i kwota brutto) zawsze na tej samej stronie, a pozycje nie wchodzą w stopkę.
    for (const s of strony) {
      for (const p of s.prymitywy) {
        if (p.rodzaj === 'tekst' && !/^Strona |^Szacunek poglądowy — nie/.test(p.tekst))
          expect(p.pozycja[1]).toBeLessThanOrEqual(210 - 10 - 8 + 1);
      }
    }
    for (let i = 0; i < 300; i++) {
      const nazwa = strony.findIndex((s) =>
        s.prymitywy.some((p) => p.rodzaj === 'tekst' && p.tekst.startsWith(`Pozycja numer ${i} z`)),
      );
      const kwota = strony.findIndex((s) =>
        s.prymitywy.some((p) => p.rodzaj === 'tekst' && p.tekst === kwotaPdf(108_000 + 2 * i)),
      );
      expect(kwota, `wiersz ${i}`).toBe(nazwa);
    }
    // Ciąg dalszy etapu ma powtórzony nagłówek.
    expect(wszystko).toContain('(ciąg dalszy)');
  });
});

describe('PDF kosztorysu: plik', () => {
  it('nazwa pliku i liczba stron: tytułowa + tabele etapów + budżet', async () => {
    const d = await dane();
    expect(nazwaPlikuKosztorysu(d)).toBe('kosztorys-Dom_zolc-2027-09-01.pdf');
    const { bajty, nazwaPliku } = await zbudujPdfKosztorysu(d, czcionki());
    expect(nazwaPliku).toMatch(/^kosztorys-.*\.pdf$/);
    expect(Buffer.from(bajty.slice(0, 5)).toString()).toBe('%PDF-');
    const dok = await PDFDocument.load(bajty);
    expect(dok.getPageCount()).toBe(stronyKosztorysu(d).length);
    // Strona tytułowa, 3 strony tabel (50 pozycji z linią źródła w 8 etapach, kolejne etapy bez
    // przerw), budżet (9 etapów, przenosi się na 2 strony) i źródła cen na ostatniej: razem 6.
    expect(dok.getPageCount()).toBe(6);
  });

  it('tekst wyciągnięty z PDF zawiera sumy etapów i brutto oraz polskie znaki', async () => {
    const d = await dane();
    const { bajty } = await zbudujPdfKosztorysu(d, czcionki());
    const strony = await tekstyStron(bajty);
    // Napis dzielony na odcinki wg czcionki (łacińska/rozszerzona), więc porównujemy bez spacji.
    const bez = (t: string) => t.replace(/\s+/g, '');
    const wszystko = bez(strony.join(''));
    expect(wszystko).not.toContain('?');
    expect(bez(strony[0] ?? '')).toContain(bez(kwotaPdf(oczekiwany.razem.bruttoGr)));
    for (const e of Object.values(oczekiwany.etapy)) {
      expect(wszystko).toContain(bez(kwotaPdf(e.bruttoGr)));
      expect(wszystko).toContain(bez(kwotaPdf(e.nettoGr)));
      expect(wszystko).toContain(bez(kwotaPdf(e.vatGr)));
    }
    for (const znaki of [
      'Szacunek poglądowy',
      'Budżet i wydatki',
      'Źródła cen',
      'niepełny',
      'Dom żółć',
      'Wykończenie wnętrz',
      'Przyłącza i przygotowanie placu',
      'Wartość fikcyjna do testów',
    ]) {
      expect(wszystko).toContain(bez(znaki));
    }
    expect(wszystko).toContain(`Strona1z${strony.length}`);
    expect(formatujKwote(1).replace(NBSP, ' ')).toBe(kwotaPdf(1));
  });
});
