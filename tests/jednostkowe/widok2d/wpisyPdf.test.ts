import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { PLAKIETKA_DZIENNIKA, type WpisZestawienia } from '@/budowa/wpisyDziennika';
import {
  ZASTRZEZENIE_WPISOW,
  nazwaPlikuWpisow,
  skrocId,
  stronyWpisow,
  zbudujPdfWpisow,
  type DaneWpisowPdf,
} from '@/widok2d/wpisyPdf';
import { LEWY, T_TEKST } from '@/widok2d/kosztorysPdf';
import { tekstPdf } from '../../e2e/tekstPdf';

// E22-05b: PDF wpisów na wzorcu wpis-dom (oczekiwane zestawienie z E22-05a).

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});
const wpisy = (
  JSON.parse(readFileSync(KATALOG + 'wpisy-dom.oczekiwane.json', 'utf8')) as {
    pelne: WpisZestawienia[];
  }
).pelne;
const baza: DaneWpisowPdf = {
  wpisy,
  nazwaProjektu: 'Dom żółć',
  adres: 'ul. Łąkowa 5, Łódź',
  zgodaNaDane: true,
  informacja: { odwolania: [], reguly: [], plakietka: PLAKIETKA_DZIENNIKA },
  data: '2027-06-19',
};
const bezBialych = (t: string) => t.replace(/\s+/g, '');
const tekstyStron = (d: DaneWpisowPdf) =>
  stronyWpisow(d).map((s) =>
    s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : [])).join('\n'),
  );
const wPdf = async (d: DaneWpisowPdf) =>
  bezBialych(await tekstPdf(Buffer.from((await zbudujPdfWpisow(d, czcionki())).bajty)));

describe('PDF wpisów: wzorzec wpisy-dom', () => {
  it('liczba stron w PDF = układu; nazwa pliku', async () => {
    const strony = stronyWpisow(baza);
    const { bajty, nazwaPliku } = await zbudujPdfWpisow(baza, czcionki());
    expect((await PDFDocument.load(bajty)).getPageCount()).toBe(strony.length);
    expect(nazwaPliku).toBe('wpisy-Dom_zolc-2027-06-19.pdf');
    expect(nazwaPlikuWpisow({ data: '2027-06-19', nazwaProjektu: 'X' })).toBe(
      'wpisy-projekt-2027-06-19.pdf',
    );
  });

  it('tekst każdego wpisu, polskie znaki, zastrzeżenie i plakietka', async () => {
    const t = await wPdf(baza);
    for (const w of wpisy) {
      expect(t, w.id).toContain(bezBialych(w.tytul));
      expect(t, w.id).toContain(bezBialych(w.tresc));
      expect(t, w.id).toContain(w.data);
    }
    expect(t).toContain('Domżółć');
    expect(t).toContain(bezBialych('ul. Łąkowa 5, Łódź'));
    expect(t).toContain(bezBialych(PLAKIETKA_DZIENNIKA));
    expect(t).not.toContain('?');
    expect(t).not.toContain('EDB');
  });

  it('zastrzeżenie na każdej stronie, numeracja stron', () => {
    const duze = { ...baza, wpisy: [...wpisy, ...wpisy, ...wpisy, ...wpisy] };
    const t = tekstyStron(duze);
    expect(t.length).toBeGreaterThanOrEqual(2);
    t.forEach((s, i) => {
      expect(s).toContain(ZASTRZEZENIE_WPISOW);
      expect(s).toContain(`Strona ${i + 1} z ${t.length}`);
    });
  });

  it('bez zgody: brak nazwy projektu i adresu', () => {
    const d = { ...baza, zgodaNaDane: false };
    const t = tekstyStron(d).join('\n');
    expect(t).not.toContain('żółć');
    expect(t).not.toContain('Łąkowa');
    expect(nazwaPlikuWpisow(d)).toBe('wpisy-projekt-2027-06-19.pdf');
  });

  it('wpis 2000 znaków: dzielony między strony, suma tekstu = wejście', async () => {
    const slowa = Array.from({ length: 250 }, (_, i) => `zażółć${String(i).padStart(3, '0')}`);
    const dlugi = slowa.join(' ').slice(0, 2000);
    const wpis: WpisZestawienia = {
      ...(wpisy[0] as WpisZestawienia),
      id: 'notatnik:dlugi0001',
      tresc: dlugi,
    };
    const d = { ...baza, wpisy: [...wpisy.slice(0, 12), wpis] };
    const strony = tekstyStron(d);
    const bez = tekstyStron({ ...baza, wpisy: wpisy.slice(0, 12) });
    expect(strony.length).toBeGreaterThan(bez.length - 1);
    // Kolumna „Treść” kolejnych stron (bez nagłówków i stopek) składa się w pełny tekst wejścia.
    const kolumny = stronyWpisow(d).map((st) =>
      st.prymitywy
        .flatMap((p) =>
          p.rodzaj === 'tekst' && p.pozycja[0] === LEWY + 118 && p.rozmiar === T_TEKST
            ? [p.tekst]
            : [],
        )
        .join(' '),
    );
    expect(bezBialych(kolumny.join(' '))).toContain(bezBialych(dlugi));
    expect(kolumny.filter((k) => k.includes('zażółć')).length).toBeGreaterThanOrEqual(2);
    // W PDF (z nagłówkami i stopkami między stronami) każde słowo treści jest obecne.
    const pdf = await wPdf(d);
    for (const sl of dlugi.split(' ')) expect(pdf).toContain(sl);
  });

  it('brak wpisów i skrócone id', () => {
    expect(tekstyStron({ ...baza, wpisy: [] }).join('\n')).toContain('Brak wpisów');
    expect(skrocId('notatnik:abcdefghijkl')).toBe('abcdefgh');
    expect(skrocId('bez-rodzaju')).toBe('bez-rodz');
  });
});
