import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import { proceduraDomu } from '@/budowa/harmonogram';
import { schematListyEtapu, type EtapIndeksu, type ListaEtapu } from '@/budowa/listy';
import { filtruj, postepCalosci, postepEtapu, punktyEtapu } from '@/budowa/postepList';
import { schematProcesu } from '@/budowa/proces';
import type { Projekt } from '@/projekt/schemat';
import {
  MAKS_NOTATKI_PDF,
  ZASTRZEZENIE_LIST,
  nazwaPlikuListy,
  skrocNotatke,
  stronyListyKontrolnej,
  zbudujPdfListy,
  type DaneListyPdf,
} from '@/widok2d/listyPdf';
import { wczytajTekst } from '@/zapis/plik';
import { tekstPdf } from '../../e2e/tekstPdf';

// E21-06a: PDF list kontrolnych na wzorcu listy-dom — strony, tytuły punktów, postęp z pliku
// oczekiwanego, zastrzeżenie, polskie znaki; 300 punktów z notatkami bez ucięcia wiersza.

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});
const plik = (s: string): unknown => JSON.parse(readFileSync(s, 'utf8'));
const proces = schematProcesu.parse(surowyProces);
const stanZero = schematListyEtapu.parse(
  plik(fileURLToPath(new URL('../../../dane/budowa/listy/stan-zero.json', import.meta.url))),
);
const fikcyjne = (plik(KATALOG + 'listy-fikcyjne.json') as unknown[]).map((l) =>
  schematListyEtapu.parse(l),
);
const listy: ListaEtapu[] = [...fikcyjne, stanZero];
const etapy: EtapIndeksu[] = listy.map((l) => ({
  id: l.etap,
  nazwa: `Etap ${l.etap}`,
  opis: 'opis',
  rodzaj: 'proces',
}));
const w = wczytajTekst(readFileSync(KATALOG + 'listy-dom.planer.json', 'utf8'));
if (!w.ok) throw new Error(w.blad.komunikat);
const projekt: Projekt = w.wartosc.projekt;
const oczekiwane = plik(KATALOG + 'listy-dom.listy-oczekiwane.json') as {
  postepEtapow: Record<string, { zrobione: number; obowiazujace: number; procent: number }>;
  postepCalosci: { zrobione: number; obowiazujace: number; procent: number };
};

const widok = punktyEtapu(listy, projekt, proceduraDomu(projekt), proces);
const baza: DaneListyPdf = {
  etapy,
  listy,
  widok,
  projekt,
  etap: 'stan-zero',
  filtr: 'wszystkie',
  wersja: 'z-wyjasnieniami',
  nazwaProjektu: 'Dom żółć',
  data: '2027-06-19',
};
const teksty = (strony: ReturnType<typeof stronyListyKontrolnej>) =>
  strony.map((s) => s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : [])).join('\n'));
const bezBialych = (t: string) => t.replace(/\s+/g, '');
const wPdf = async (d: DaneListyPdf) =>
  bezBialych(await tekstPdf(Buffer.from((await zbudujPdfListy(d, czcionki())).bajty)));

describe('PDF list kontrolnych: wzorzec listy-dom, etap stan-zero', () => {
  it('liczba stron w PDF = liczba stron układu', async () => {
    const strony = stronyListyKontrolnej(baza);
    expect(strony.length).toBeGreaterThanOrEqual(2);
    const { bajty, nazwaPliku } = await zbudujPdfListy(baza, czcionki());
    expect((await PDFDocument.load(bajty)).getPageCount()).toBe(strony.length);
    expect(nazwaPliku).toBe('listy-Dom_zolc-2027-06-19.pdf');
    expect(nazwaPlikuListy({ data: '2027-06-19' })).toBe('listy-projekt-2027-06-19.pdf');
  });

  it('tekst z PDF: tytuły punktów etapu, postęp z pliku oczekiwanego, zastrzeżenie, polskie znaki', async () => {
    const t = await wPdf(baza);
    for (const p of widok.punkty.filter((x) => x.etapId === 'stan-zero')) {
      expect(t, p.id).toContain(bezBialych(p.tytul));
    }
    const e = oczekiwane.postepEtapow['stan-zero'];
    expect(t).toContain(
      bezBialych(`${e?.zrobione} z ${e?.obowiazujace} zrobione (${e?.procent} %)`),
    );
    expect(t).toContain(bezBialych(ZASTRZEZENIE_LIST));
    expect(t).toContain('Domżółć');
    expect(t).toContain(bezBialych('wersja robocza'));
    expect(t).not.toContain('?');
    // Inne etapy nie trafiają do PDF etapu.
    expect(t).not.toContain(bezBialych('Etap finanse'));
  });

  it('całość: postęp całości i sekcje wszystkich etapów', () => {
    const d = { ...baza, etap: null };
    const t = teksty(stronyListyKontrolnej(d)).join('\n');
    const c = oczekiwane.postepCalosci;
    expect(postepCalosci(widok)).toMatchObject(c);
    expect(t).toContain(
      `Postęp całości: ${c.zrobione} z ${c.obowiazujace} zrobione (${c.procent} %)`,
    );
    for (const e of etapy) {
      const o = oczekiwane.postepEtapow[e.id];
      expect(t).toContain(`${e.nazwa} — ${o?.zrobione} z ${o?.obowiazujace} zrobione`);
    }
  });

  it('filtr „do zrobienia” pomija odhaczone; „wszystkie” je zawiera', () => {
    const zrobiony = widok.punkty.find((p) => p.etapId === 'stan-zero' && p.status === 'done');
    const doZrobienia = widok.punkty.find(
      (p) => p.etapId === 'stan-zero' && p.obowiazuje && p.status === 'todo',
    );
    expect(zrobiony).toBeDefined();
    expect(doZrobienia).toBeDefined();
    const wszystkie = teksty(stronyListyKontrolnej(baza)).join('\n');
    const filtrowane = teksty(stronyListyKontrolnej({ ...baza, filtr: 'do-zrobienia' })).join('\n');
    expect(wszystkie).toContain(zrobiony?.tytul);
    expect(filtrowane).not.toContain(zrobiony?.tytul);
    expect(filtrowane).toContain(doZrobienia?.tytul);
    // Postęp nie zależy od filtra.
    expect(filtrowane).toContain(`${postepEtapu(widok, 'stan-zero').zrobione} z `);
    expect(filtruj(widok.punkty, 'do-zrobienia').length).toBeGreaterThan(0);
  });

  it('wersja „ze szczegółami” dodaje „Jak sprawdzić”, „z wyjaśnieniami” — nie', () => {
    const a = teksty(stronyListyKontrolnej(baza)).join('\n');
    const b = teksty(stronyListyKontrolnej({ ...baza, wersja: 'ze-szczegolami' })).join('\n');
    expect(a).toContain('Po co:');
    expect(a).not.toContain('Jak sprawdzić:');
    expect(b).toContain('Jak sprawdzić:');
  });

  it('kratka przy każdym wyświetlanym punkcie; zrobione — wypełniona', () => {
    const strony = stronyListyKontrolnej({ ...baza, filtr: 'do-zrobienia' });
    const kratki = strony.flatMap((s) => s.prymitywy.filter((p) => p.rodzaj === 'wielokat'));
    // Plakietki „wersja robocza” też są wielokątami (1 na stronę tytułową + 1 na etap).
    const punkty = filtruj(widok.punkty, 'do-zrobienia').filter((p) => p.etapId === 'stan-zero');
    expect(kratki.length).toBe(punkty.length + 2);
  });

  it('pusty wynik filtra wybranego etapu: komunikat', () => {
    const pusty: DaneListyPdf = {
      ...baza,
      etap: 'projekt',
      filtr: 'krytyczne',
      widok: {
        ...widok,
        punkty: widok.punkty.filter((p) => p.etapId !== 'projekt' || p.krytyczny === false),
      },
    };
    const t = teksty(stronyListyKontrolnej(pusty)).join('\n');
    expect(t).toContain('Brak punktów spełniających wybrany filtr.');
  });
});

describe('skrocNotatke', () => {
  it('zwija białe znaki, skraca długie z wielokropkiem', () => {
    expect(skrocNotatke(' a \n\n b\t c ')).toBe('a b c');
    const d = skrocNotatke('ż'.repeat(500));
    expect([...d]).toHaveLength(MAKS_NOTATKI_PDF);
    expect(d.endsWith('…')).toBe(true);
  });
});

describe('PDF list kontrolnych: 300 punktów z notatkami', () => {
  it('żaden wiersz nie wychodzi poza dolny margines, wszystkie punkty są w tekście', async () => {
    const punkty = Array.from({ length: 300 }, (_, i) => ({
      ...(stanZero.punkty[0] as ListaEtapu['punkty'][number]),
      id: `p-${i}`,
      krok: undefined,
      listaKontrolna: undefined,
      tytul: `Punkt testowy numer ${i} z dość długim tytułem, który zawija się w kolumnie tytułów`,
      szczegol: 'Długi opis sprawdzenia '.repeat(20).trim(),
    }));
    const lista: ListaEtapu = { ...stanZero, punkty };
    const stan = Object.fromEntries(
      punkty.map((p, i) => [
        p.id,
        {
          notes: `Notatka ${i} `.repeat(60),
          who: 'Jan Kowalski',
          ...(i % 3 === 0 ? { status: 'done' as const, on: '2027-01-02' } : {}),
        },
      ]),
    );
    const p: Projekt = { ...projekt, checklist: [], checks: { state: stan, custom: [] } };
    const wid = punktyEtapu([lista], p, null);
    const d: DaneListyPdf = {
      ...baza,
      listy: [lista],
      widok: wid,
      projekt: p,
      etap: null,
      etapy: [etapy.find((e) => e.id === 'stan-zero') as EtapIndeksu],
      wersja: 'ze-szczegolami',
    };
    const strony = stronyListyKontrolnej(d);
    expect(strony.length).toBeGreaterThan(20);
    const tekst = teksty(strony).join('\n');
    for (let i = 0; i < 300; i++) expect(tekst).toContain(`numer ${i} `);
    for (const s of strony) {
      for (const pr of s.prymitywy) {
        if (pr.rodzaj === 'tekst')
          expect(pr.pozycja[1], pr.tekst).toBeLessThanOrEqual(210 - 10 + 2);
      }
    }
    // Wiersz nie jest dzielony: kratka i jej tytuł są na tej samej stronie.
    for (const s of strony) {
      const t = s.prymitywy
        .filter((x) => x.rodzaj === 'tekst')
        .map((x) => (x.rodzaj === 'tekst' ? x.tekst : ''));
      const meta = t.filter((x) => x.startsWith('Status:')).length;
      const tytuly = t.filter((x) => x.startsWith('Punkt testowy numer')).length;
      expect(meta).toBe(tytuly);
    }
  });
});
