import { readFileSync } from 'node:fs';
import { PDFDocument, PDFRawStream, PDFRef, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import fontkit from '@pdf-lib/fontkit';
import { zestawAplikacji } from '@/app/zestawAplikacji';
import { informacjaOZestawie } from '@/reguly/zestaw';
import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';
import type { InformacjaOZestawie } from '@/reguly/zestaw';
import {
  dobierzUklad,
  mmNaPunktyPdf,
  mmPapieruNaPunkty,
  nazwaPlikuPdf,
  obwiedniaRzutu,
  opisRysunku,
  podzialkaPdf,
  type Uklad,
} from '@/widok2d/eksportPdf';
import { zbudujPdf } from '@/widok2d/pdf';

const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});

const ZESTAW: InformacjaOZestawie = {
  id: 'WT-2024',
  nazwa: 'Warunki techniczne',
  wersja: '2024.1',
  stanPrawnyNa: '2024-01-01',
  kompletny: true,
  liczbaRegul: 3,
  liczbaNiezweryfikowanych: 0,
  doUzupelnienia: [],
};

const kwadrat10m = (): Projekt => {
  const p = projektDemo();
  return {
    ...p,
    site: {
      ...p.site,
      boundary: [
        [0, 0],
        [10_000, 0],
        [10_000, 10_000],
        [0, 10_000],
      ],
    },
    objects: [],
  };
};

const uklad = (projekt: Projekt, wybor = {}): Uklad => {
  const u = dobierzUklad(obwiedniaRzutu(projekt), wybor);
  if (!u.ok) throw new Error(u.blad);
  return u.wartosc;
};

describe('przeliczenie mm świata → punkty PDF', () => {
  it('10 m przy 1:100 = 100 mm papieru = 283,46 pt', () => {
    expect(mmNaPunktyPdf(10_000, 100)).toBeCloseTo(283.46, 2);
    expect(mmPapieruNaPunkty(100)).toBeCloseTo(283.46, 2);
    expect(mmNaPunktyPdf(1000, 100)).toBeCloseTo(mmPapieruNaPunkty(10), 10);
    expect(mmNaPunktyPdf(10_000, 200)).toBeCloseTo(mmPapieruNaPunkty(50), 10);
  });
});

describe('podziałka', () => {
  it('5 m (1:100) i 10 m (1:200) to 50 mm papieru, 5 przedziałów', () => {
    expect(podzialkaPdf(100)).toEqual({ dlugoscMm: 5000, przedzialy: 5, dlugoscPapieru: 50 });
    expect(podzialkaPdf(200)).toEqual({ dlugoscMm: 10_000, przedzialy: 5, dlugoscPapieru: 50 });
  });
});

describe('dobór skali i arkusza', () => {
  it('mały rzut: 1:100 na A4; demo 20,8 × 48,1 m: 1:200 na A3', () => {
    expect(uklad(kwadrat10m())).toMatchObject({ skala: 100, arkusz: 'A4' });
    expect(uklad(projektDemo())).toMatchObject({ skala: 200, arkusz: 'A3', orientacja: 'pionowa' });
  });
  it('szeroki rzut dostaje orientację poziomą', () => {
    const w = dobierzUklad({ min: [0, 0], max: [24_000, 10_000] });
    expect(w.ok && w.wartosc).toMatchObject({ skala: 100, arkusz: 'A4', orientacja: 'pozioma' });
  });
  it('wybrany układ, w którym się nie mieści, podpowiada pasujący', () => {
    const w = dobierzUklad(obwiedniaRzutu(projektDemo()), { skala: 100, arkusz: 'A4' });
    expect(w).toMatchObject({ ok: false });
    expect(!w.ok && w.blad).toContain('1:200 na arkuszu A3');
  });
  it('rzut większy niż 1:200 A3: komunikat', () => {
    const w = dobierzUklad({ min: [0, 0], max: [100_000, 100_000] });
    expect(!w.ok && w.blad).toContain('nawet w skali 1:200 na arkuszu A3');
  });
});

describe('opis rysunku', () => {
  const dane = (p: Projekt, zestaw: InformacjaOZestawie | null = ZESTAW) => ({
    projekt: p,
    zestaw,
    dataWydruku: '2026-10-30',
  });
  const teksty = (p: Projekt, zestaw?: InformacjaOZestawie | null) =>
    opisRysunku(dane(p, zestaw), uklad(p))
      .prymitywy.filter((x) => x.rodzaj === 'tekst')
      .map((x) => x.tekst);

  it('demo: wymiary boków, etykieta domu, tabelka i zastrzeżenie', () => {
    const t = teksty(projektDemo());
    expect(t).toEqual(expect.arrayContaining(['20,80 m', '48,10 m', 'dom']));
    expect(t.join('\n')).toContain('Pole działki: 1000,48 m²');
    expect(t.join('\n')).toContain('Działka: demonstracyjna, bez numeru ewidencyjnego');
    expect(t.join('\n')).not.toContain('Działka: —');
    expect(t.join('\n')).toContain('Data wydruku: 2026-10-30');
    expect(t.join('\n')).toContain('wersja 2024.1; stan prawny na 2024-01-01');
    expect(t).toContain('Skala 1:200 — drukować w 100%, bez dopasowania do strony');
    expect(t).toContain('Pomoc w planowaniu, nie projekt budowlany ani opinia projektanta');
    expect(t).toContain('N');
  });
  it('pusty zestaw: „zestaw niekompletny”', () => {
    const niepelny = { ...ZESTAW, kompletny: false, stanPrawnyNa: null, liczbaRegul: 0 };
    expect(teksty(projektDemo(), niepelny).join('\n')).toContain('Zestaw niekompletny');
    expect(teksty(projektDemo(), null).join('\n')).toContain('Zestaw niekompletny');
  });
  it('granica: 4 linie o długości boku w skali; wymiar ręczny dostaje opis', () => {
    const p = kwadrat10m();
    const opis = opisRysunku(
      dane({ ...p, dimensions: [{ id: 'w1', a: [1000, 1000], b: [6000, 1000] }] }),
      uklad(p),
    );
    const dlugosci = opis.prymitywy
      .filter((x) => x.rodzaj === 'linia')
      .map((x) => Math.hypot(x.do[0] - x.od[0], x.do[1] - x.od[1]));
    expect(dlugosci.filter((d) => Math.abs(d - 100) < 1e-9).length).toBeGreaterThanOrEqual(4);
    expect(opis.prymitywy.some((x) => x.rodzaj === 'tekst' && x.tekst === '5,00 m')).toBe(true);
  });
  it('północ: strzałka obrócona o site.north', () => {
    const p = kwadrat10m();
    const strzalka = (north: number) =>
      opisRysunku(dane({ ...p, site: { ...p.site, north } }), uklad(p)).prymitywy.find(
        (x) => x.rodzaj === 'wielokat' && x.wypelnienie === 0,
      );
    const [g, w] = [strzalka(0), strzalka(9000)];
    if (g?.rodzaj !== 'wielokat' || w?.rodzaj !== 'wielokat') throw new Error('brak strzałki');
    // Północ w górę (0°): grot nad środkiem; 90° zgodnie z zegarem: grot na prawo.
    expect(g.punkty[0]?.[1]).toBeLessThan(g.punkty[2]?.[1] ?? 0);
    expect(w.punkty[0]?.[0]).toBeGreaterThan(w.punkty[2]?.[0] ?? 0);
  });
  it('nazwa pliku', () => {
    expect(nazwaPlikuPdf(kwadrat10m(), 100)).toBe('dzialka-projekt-1-100.pdf');
    const p = kwadrat10m();
    expect(nazwaPlikuPdf({ ...p, site: { ...p.site, parcelId: '1/2' } }, 200)).toBe(
      'dzialka-1_2-1-200.pdf',
    );
  });
});

/** Zawartość strony 1 jako tekst operatorów PDF. */
async function tresc(bajty: Uint8Array): Promise<{ tekst: string; szer: number; wys: number }> {
  const dok = await PDFDocument.load(bajty);
  const strona = dok.getPage(0);
  const kontekst = dok.context;
  const zawartosc = strona.node.Contents();
  const strumienie = zawartosc && 'asArray' in zawartosc ? zawartosc.asArray() : [zawartosc];
  let tekst = '';
  for (const s of strumienie) {
    const obiekt = s instanceof PDFRef ? kontekst.lookup(s) : s;
    if (obiekt instanceof PDFRawStream) {
      tekst += `${Buffer.from(decodePDFRawStream(obiekt).decode()).toString('latin1')}\n`;
    }
  }
  return { tekst, szer: strona.getWidth(), wys: strona.getHeight() };
}

describe('test akceptacyjny: PDF w skali', () => {
  it('odcinek 10 m mierzy na wydruku 100 mm (1:100), strona A4', async () => {
    const p = kwadrat10m();
    const u = uklad(p, { skala: 100 });
    const bajty = await zbudujPdf(
      opisRysunku({ projekt: p, zestaw: ZESTAW, dataWydruku: '2026-10-30' }, u),
      czcionki(),
    );
    expect(Buffer.from(bajty.slice(0, 5)).toString()).toBe('%PDF-');
    const { tekst, szer, wys } = await tresc(bajty);
    expect(szer).toBeCloseTo(mmPapieruNaPunkty(210), 0);
    expect(wys).toBeCloseTo(mmPapieruNaPunkty(297), 0);
    // Odcinki „x y m x y l S” — długość w punktach → mm.
    const liczba = '(-?\\d+(?:\\.\\d+)?)';
    const re = new RegExp(`${liczba} ${liczba} m\\s+${liczba} ${liczba} l\\s+S`, 'g');
    const dlugosciMm = [...tekst.matchAll(re)].map((m) => {
      const [x0, y0, x1, y1] = m.slice(1).map(Number) as [number, number, number, number];
      return (Math.hypot(x1 - x0, y1 - y0) / 72) * 25.4;
    });
    // Boki granicy 10 m i ich linie wymiarowe: osiem odcinków po 100 mm ± 0,1 mm.
    const sto = dlugosciMm.filter((d) => Math.abs(d - 100) <= 0.1);
    expect(sto.length).toBeGreaterThanOrEqual(8);
  });

  it('demo na A3 w 1:200 z polskimi znakami generuje poprawny PDF', async () => {
    const p = projektDemo();
    const u = uklad(p);
    const bajty = await zbudujPdf(
      opisRysunku({ projekt: p, zestaw: null, dataWydruku: '2026-10-30' }, u),
      czcionki(),
    );
    const { szer, wys } = await tresc(bajty);
    expect(szer).toBeCloseTo(mmPapieruNaPunkty(297), 0);
    expect(wys).toBeCloseTo(mmPapieruNaPunkty(420), 0);
    expect(bajty.length).toBeGreaterThan(5000);
  });
});

describe('tabelka mieści się w kolumnie', () => {
  it('A4 pion z prawdziwym zestawem: żaden tekst nie wychodzi poza stronę (metryki Roboto)', async () => {
    const info = informacjaOZestawie(zestawAplikacji());
    const p = kwadrat10m();
    const u = uklad(p, { skala: 100, arkusz: 'A4' });
    const opis = opisRysunku({ projekt: p, zestaw: info, dataWydruku: '2026-10-30' }, u);
    const dok = await PDFDocument.create();
    dok.registerFontkit(fontkit);
    const c = czcionki();
    const lac = await dok.embedFont(c.lacinska);
    const ext = await dok.embedFont(c.rozszerzona);
    const szer = (t: string, r: number) =>
      [...t].reduce(
        (s, z) => s + (/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(z) ? ext : lac).widthOfTextAtSize(z, r),
        0,
      );
    const lewe = opis.prymitywy.filter((x) => x.rodzaj === 'tekst' && x.kotwica === 'lewo');
    expect(lewe.length).toBeGreaterThanOrEqual(5);
    for (const x of lewe) {
      if (x.rodzaj !== 'tekst') continue;
      const mm = szer(x.tekst, x.rozmiar * (72 / 25.4)) / (72 / 25.4);
      expect(x.pozycja[0] + mm, x.tekst).toBeLessThanOrEqual(u.szerokosc - 10);
    }
  });
});
