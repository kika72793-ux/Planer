import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFRawStream, PDFRef, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { Dom, Projekt } from '@/projekt/schemat';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { formatujPole } from '@/wspolne/jednostki';
import { dobierzUklad, mmPapieruNaPunkty, obwiedniaRzutu, opisRysunku } from '@/widok2d/eksportPdf';
import { zbudujPdf } from '@/widok2d/pdf';
import { mebleWidoku, wczytajDaneMebli, type DaneMebli } from '@/widok2d/mebleWidoku';
import {
  DOPISEK_METRAZU,
  GR_MEBEL,
  kondygnacjeDoRzutu,
  stronaKondygnacji,
  stronyKondygnacji,
} from '@/widok2d/rzutKondygnacjiPdf';
import { wczytajTekst } from '@/zapis/plik';

// E13-02d: rzut kondygnacji w PDF — strony w skali, tabela metraży = pomieszczeniaKondygnacji.

const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});
const projekt: Projekt = (() => {
  const w = wczytajTekst(
    readFileSync(new URL('../../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url), 'utf8'),
  );
  if (!w.ok) throw new Error('wzorzec');
  return w.wartosc.projekt;
})();
const dom = projekt.objects.find((o) => o.id === 'dom-1') as Dom;

const teksty = (p: { prymitywy: { rodzaj: string; tekst?: string }[] }) =>
  p.prymitywy.flatMap((x) => (x.rodzaj === 'tekst' && x.tekst ? [x.tekst] : []));

describe('wybór kondygnacji do rzutu', () => {
  it('wszystkie: trzy strony domu; aktywna: jedna; dom z jedną kondygnacją: żadnej', () => {
    expect(kondygnacjeDoRzutu(projekt, 'wszystkie', null).map((k) => k.floorId)).toEqual([
      'dom-1-piwnica',
      'dom-1-parter',
      'dom-1-pietro',
    ]);
    expect(kondygnacjeDoRzutu(projekt, 'aktywna', 'dom-1-pietro').map((k) => k.floorId)).toEqual([
      'dom-1-pietro',
    ]);
    expect(kondygnacjeDoRzutu(projekt, 'aktywna', null).map((k) => k.floorId)).toEqual([
      'dom-1-parter',
    ]);
    const jedna = { ...projekt, objects: [{ ...dom, floors: [dom.floors[1]] }] } as Projekt;
    expect(kondygnacjeDoRzutu(jedna, 'wszystkie', null)).toEqual([]);
  });
});

describe('strona kondygnacji', () => {
  const s = stronaKondygnacji(projekt, dom, 'dom-1-parter');
  it('tytuł, tabela = wynik pomieszczeniaKondygnacji, dopisek o normie', () => {
    if (!s) throw new Error('brak strony');
    const t = teksty(s.strona);
    expect(t).toContain('Rzut: Parter');
    const pom = pomieszczeniaKondygnacji(projekt, 'dom-1', 'dom-1-parter').pomieszczenia;
    expect(pom.length).toBeGreaterThan(0);
    pom.forEach((p, k) => {
      expect(t).toContain(`${k + 1}. ${p.nazwa}`);
      expect(t).toContain(formatujPole(p.poleMm2));
    });
    expect(t).toContain(formatujPole(pom.reduce((a, p) => a + p.poleMm2, 0)));
    expect(t.join(' ')).toContain('Powierzchnia użytkowa — orientacyjnie');
    expect(DOPISEK_METRAZU).toContain('PN-ISO 9836 do weryfikacji');
  });
  it('skala: obrys domu 10 m ma 100 mm papieru w 1:100', () => {
    if (!s) throw new Error('brak strony');
    expect(s.skala).toBe(100);
    const bok = s.strona.prymitywy.filter(
      (x) =>
        x.rodzaj === 'linia' &&
        x.grubosc === 0.5 &&
        Math.abs(Math.hypot(x.do[0] - x.od[0], x.do[1] - x.od[1]) - 100) < 1e-6,
    );
    expect(bok).toHaveLength(4);
  });
  it('schody parteru i otwór schodów piwnicy są na rzucie parteru', () => {
    if (!s) throw new Error('brak strony');
    const wielokaty = s.strona.prymitywy.filter((x) => x.rodzaj === 'wielokat').length;
    expect(wielokaty).toBeGreaterThan(15); // stopnie + obrys + strzałka + pokoje
    expect(s.strona.prymitywy.some((x) => x.rodzaj === 'linia' && x.kreska?.[0] === 1.5)).toBe(
      true,
    );
  });
});

describe('PDF z rzutami kondygnacji', () => {
  it('1 strona działki + 3 strony kondygnacji w skali; odcinek 10 m = 100 mm ±0,5 pt; teksty w marginesie', async () => {
    const { strony, uwagi } = stronyKondygnacji(projekt, 'wszystkie', null);
    expect(uwagi).toEqual([]);
    expect(strony).toHaveLength(3);
    const uklad = dobierzUklad(obwiedniaRzutu(projekt));
    if (!uklad.ok) throw new Error(uklad.blad);
    const opis = opisRysunku({ projekt, zestaw: null, dataWydruku: '2026-11-03' }, uklad.wartosc);
    const bajty = await zbudujPdf(opis, czcionki(), strony);
    const dok = await PDFDocument.load(bajty);
    expect(dok.getPageCount()).toBe(4);

    // Strona 2 (piwnica): odcinki 10 m — boki obrysu domu — mierzą 100 mm ±0,5 pt.
    const strona = dok.getPage(1);
    const zawartosc = strona.node.Contents();
    const strumienie = zawartosc && 'asArray' in zawartosc ? zawartosc.asArray() : [zawartosc];
    let tekst = '';
    for (const sr of strumienie) {
      const o = sr instanceof PDFRef ? dok.context.lookup(sr) : sr;
      if (o instanceof PDFRawStream) {
        tekst += `${Buffer.from(decodePDFRawStream(o).decode()).toString('latin1')}\n`;
      }
    }
    const l = '(-?\\d+(?:\\.\\d+)?)';
    const re = new RegExp(`${l} ${l} m\\s+${l} ${l} l\\s+S`, 'g');
    const dlugosci = [...tekst.matchAll(re)].map((m) => {
      const [x0, y0, x1, y1] = m.slice(1).map(Number) as [number, number, number, number];
      return Math.hypot(x1 - x0, y1 - y0);
    });
    const wzorzec10m = mmPapieruNaPunkty(100);
    expect(dlugosci.filter((d) => Math.abs(d - wzorzec10m) <= 0.5).length).toBeGreaterThanOrEqual(
      4,
    );

    // Metryki Roboto: żaden tekst lewej kotwicy nie wychodzi poza margines strony.
    const dokF = await PDFDocument.create();
    dokF.registerFontkit(fontkit);
    const c = czcionki();
    const lac = await dokF.embedFont(c.lacinska);
    const ext = await dokF.embedFont(c.rozszerzona);
    const szer = (t: string, r: number) =>
      [...t].reduce(
        (s, z) => s + (/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(z) ? ext : lac).widthOfTextAtSize(z, r),
        0,
      );
    for (const st of strony) {
      for (const x of st.prymitywy) {
        if (x.rodzaj !== 'tekst' || x.kotwica !== 'lewo') continue;
        const mm = szer(x.tekst, x.rozmiar * (72 / 25.4)) / (72 / 25.4);
        expect(x.pozycja[0] + mm, x.tekst).toBeLessThanOrEqual(st.szerokosc - 10);
      }
    }
  });
});

describe('meble na rzutach kondygnacji (E15-02e)', () => {
  const kolizje: Projekt = (() => {
    const w = wczytajTekst(
      readFileSync(new URL('../../wzorcowe/meble-kolizje.planer.json', import.meta.url), 'utf8'),
    );
    if (!w.ok) throw new Error('wzorzec');
    return w.wartosc.projekt;
  })();
  const domM = kolizje.objects.find((o) => o.id === 'dom-1') as Dom;
  let dane: DaneMebli;
  const gotowe = wczytajDaneMebli().then((d) => (dane = d));
  const meble = (dom: Dom, floorId: string) =>
    mebleWidoku(kolizje, floorId, dane).filter((w) => w.klucz.domId === dom.id);
  const symbole = (s: { prymitywy: { rodzaj: string; grubosc?: number }[] }) =>
    s.prymitywy.filter((x) => x.rodzaj === 'wielokat' && x.grubosc === GR_MEBEL);

  it('liczba symboli = liczba mebli kondygnacji; szafka 600 mm = 6 mm w 1:100', async () => {
    await gotowe;
    for (const [floorId, liczba] of [
      ['dom-1-parter', 16],
      ['dom-1-pietro', 2],
    ] as const) {
      const s = stronaKondygnacji(kolizje, domM, floorId, meble);
      expect(s?.skala).toBe(100);
      expect(symbole(s?.strona ?? { prymitywy: [] })).toHaveLength(liczba);
    }
    const s = stronaKondygnacji(kolizje, domM, 'dom-1-parter', meble);
    // m-styk-1: szafka dolna 600 × 630 mm bez obrotu → obrys 6 × 6,3 mm papieru.
    const szerokosci = symbole(s?.strona ?? { prymitywy: [] }).map((x) => {
      if (x.rodzaj !== 'wielokat') return 0;
      const xs = (x as unknown as { punkty: [number, number][] }).punkty.map((p) => p[0]);
      return Math.max(...xs) - Math.min(...xs);
    });
    const pt = (mm: number) => (mm * 72) / 25.4;
    expect(szerokosci.filter((w) => Math.abs(pt(w) - pt(6)) <= 0.5).length).toBeGreaterThanOrEqual(
      3,
    );
  });

  it('PDF z meblami ma strony kondygnacji; bez opcji — brak symboli', async () => {
    await gotowe;
    const z = stronyKondygnacji(kolizje, 'wszystkie', null, meble);
    const bez = stronyKondygnacji(kolizje, 'wszystkie', null);
    expect(z.strony).toHaveLength(2);
    expect(z.strony.flatMap(symbole)).toHaveLength(18);
    expect(bez.strony.flatMap(symbole)).toHaveLength(0);
    const uklad = dobierzUklad(obwiedniaRzutu(kolizje));
    if (!uklad.ok) throw new Error(uklad.blad);
    const opis = opisRysunku(
      { projekt: kolizje, zestaw: null, dataWydruku: '2026-11-09' },
      uklad.wartosc,
    );
    const bajty = await zbudujPdf(opis, czcionki(), z.strony);
    expect((await PDFDocument.load(bajty)).getPageCount()).toBe(3);
  });
});
