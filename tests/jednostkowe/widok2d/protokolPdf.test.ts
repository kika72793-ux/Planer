import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import surowe from '@dane/budowa/protokoly.json';
import {
  schematDanychProtokolow,
  rodzajeDlaPunktu,
  type RodzajProtokolu,
} from '@/budowa/protokoly';
import type { Projekt } from '@/projekt/schemat';
import {
  ZASTRZEZENIE_PROTOKOLU,
  nazwaPlikuProtokolu,
  stronyProtokolu,
  zbudujPdfProtokolu,
  type DaneProtokoluPdf,
} from '@/widok2d/protokolPdf';
import { wczytajTekst } from '@/zapis/plik';
import { tekstPdf } from '../../e2e/tekstPdf';

// E22-04b: PDF protokołu na wzorcu protokoly-dom — pola, wartości z jednostkami, wynik,
// zastrzeżenie, polskie znaki; 30 pól bez ucięcia wiersza.

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});
const dane = schematDanychProtokolow.parse(surowe);
const w = wczytajTekst(readFileSync(KATALOG + 'protokoly-dom.planer.json', 'utf8'));
if (!w.ok) throw new Error(w.blad.komunikat);
const projekt: Projekt = w.wartosc.projekt;
const bezBialych = (t: string) => t.replace(/\s+/g, '');
const wPdf = async (d: DaneProtokoluPdf) =>
  bezBialych(await tekstPdf(Buffer.from((await zbudujPdfProtokolu(d, czcionki())).bajty)));

function dla(punkt: string): DaneProtokoluPdf {
  const pr = projekt.checks?.state?.[punkt]?.protocols?.[0];
  const rodzaj = rodzajeDlaPunktu(dane, punkt).find((r) => r.id === pr?.kind);
  if (!pr || !rodzaj) throw new Error(`brak protokołu przy ${punkt}`);
  return {
    rodzaj,
    protokol: pr,
    punkt: { tytul: 'Próba szczelności żółć', etap: 'Instalacje' },
    nazwaProjektu: 'Dom żółć',
  };
}

describe('PDF protokołu: wzorzec protokoly-dom', () => {
  it.each(['in-woda-proba', 'in-co-proba', 'in-gaz-proba', 'in-elektryka-pomiary'])(
    '%s: nazwy pól, wartości z jednostkami, wynik, zastrzeżenie',
    async (punkt) => {
      const d = dla(punkt);
      const t = await wPdf(d);
      for (const p of d.rodzaj.pola) {
        const v = d.protokol.values[p.id];
        if (v === undefined) continue;
        expect(t).toContain(bezBialych(p.nazwa));
      }
      expect(t).toContain(bezBialych(ZASTRZEZENIE_PROTOKOLU));
      expect(t).toContain(
        d.protokol.result === 'pass'
          ? 'Wynikwpisanyprzezpodpisującego:pozytywny'
          : 'Wynikwpisanyprzezpodpisującego:negatywny',
      );
      expect(t).toContain(bezBialych(`Podpisujący: ${d.protokol.signedBy}`));
      expect(t).toContain('Domżółć');
      expect(t).toContain('Podpisosobywykonującejpróbę');
    },
  );

  it('wartości z jednostkami w wierszach układu', () => {
    const t = stronyProtokolu(dla('in-woda-proba'))
      .flatMap((s) => s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : [])))
      .join('|');
    expect(t).toContain('900|kPa');
    expect(t).toContain('30|min');
    expect(t).toContain('tak|');
    const el = stronyProtokolu(dla('in-elektryka-pomiary'))
      .flatMap((s) => s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : [])))
      .join('|');
    expect(el).toContain('negatywny');
    expect(el).toContain('500000|');
  });

  it('nazwa pliku z rodzaju i daty', async () => {
    const d = dla('in-woda-proba');
    expect(nazwaPlikuProtokolu(d)).toBe('protokol-woda-2027-06-10.pdf');
    expect((await zbudujPdfProtokolu(d, czcionki())).nazwaPliku).toBe(
      'protokol-woda-2027-06-10.pdf',
    );
  });

  it('30 pól: wszystkie wiersze w granicach strony, kolejne strony mają nagłówek tabeli', async () => {
    const pola = Array.from({ length: 30 }, (_, i) => ({
      id: `pole-${i + 1}`,
      nazwa: `Pole żółwia numer ${i + 1} z dość długą nazwą do zawinięcia w wierszu tabeli`,
      jednostka: 'kPa' as const,
      rodzaj: 'liczba' as const,
    }));
    const rodzaj: RodzajProtokolu = {
      id: 'duzy',
      nazwa: 'Duży',
      opis: 'x',
      punkty: ['p'],
      pola,
      doUzupelnienia: 'x',
    };
    const values = Object.fromEntries(pola.map((p, i) => [p.id, i + 100]));
    const d: DaneProtokoluPdf = {
      rodzaj,
      protokol: { kind: 'duzy', on: '2027-07-01', values, result: 'pass' },
    };
    const strony = stronyProtokolu(d);
    for (const s of strony) {
      for (const p of s.prymitywy) {
        if (p.rodzaj === 'tekst') expect(p.pozycja[1]).toBeLessThan(s.wysokosc - 8);
      }
    }
    const tekst = strony.flatMap((s) =>
      s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : [])),
    );
    for (let i = 1; i <= 30; i++) {
      expect(
        tekst.some((t) => t.includes(`numer ${i} `) || t.startsWith(`Pole żółwia numer ${i} `)),
      ).toBe(true);
      expect(tekst).toContain(String(i + 99));
    }
    if (strony.length > 1) {
      const nag = strony.map(
        (s) => s.prymitywy.filter((p) => p.rodzaj === 'tekst' && p.tekst === 'Wartość').length,
      );
      expect(nag.slice(0, -1).every((n) => n === 1)).toBe(true);
    }
    const t = await wPdf(d);
    expect(t).toContain('Poleżółwianumer30');
  });
});
