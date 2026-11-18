import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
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
import type { PlanMozaiki } from '@/gis/ortofoto';
import { naLokalny } from '@/gis/uklad';
import type { Warstwica } from '@/gis/warstwice';
import { projektDemo } from '@/projekt/demo';
import type { Projekt } from '@/projekt/schemat';
import {
  MARGINES,
  TABLICZKA_WYS,
  WYSOKOSC_TABELKI,
  dobierzUklad,
  mmPapieruNaPunkty,
  obwiedniaRzutu,
  opisRysunku,
  poleRysunku,
  przytnijOdcinek,
  type GeoportalPdf,
  type Uklad,
} from '@/widok2d/eksportPdf';
import { przygotujGeoportalPdf } from '@/widok2d/geoportalPdf';
import { zbudujPdf } from '@/widok2d/pdf';

// E11-06a: zdjęcie, warstwice, atrybucja i zastrzeżenia w PDF; bez opcji — PDF jak dotąd.

const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});
const ORIGIN: [number, number] = [500_000_000, 300_000_000];
const projekt = (): Projekt => {
  const p = projektDemo();
  return {
    ...p,
    site: {
      ...p.site,
      source: 'uldk',
      parcelId: '141201_1.0001.1',
      origin2180: ORIGIN,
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
const uklad = (p: Projekt, wybor = {}): Uklad => {
  const u = dobierzUklad(obwiedniaRzutu(p), wybor);
  if (!u.ok) throw new Error(u.blad);
  return u.wartosc;
};

/** Minimalny JPEG 200 × 200 (tylko nagłówki — pdf-lib czyta wymiary z SOF0). */
const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0xc8, 0x00, 0xc8, 0x03, 0x01, 0x11, 0x00, 0x02,
  0x11, 0x00, 0x03, 0x11, 0x00, 0xff, 0xd9,
]);
// Syntetyczny kafel: 200 × 200 px po 100 mm; lewy górny róg (-5000, 15000) mm lokalnych.
const plan = {
  cel: 'roboczy',
  poziom: 3,
  mmNaPx: 100,
  kafelPx: [200, 200],
  szerokoscPx: 200,
  wysokoscPx: 200,
  prostokat: { xMm: -5000, yMm: 15_000, szerokoscMm: 20_000, wysokoscMm: 20_000 },
  kafle: [],
  liczbaLuk: 0,
  ostrzezenia: [],
} as unknown as PlanMozaiki;
const warstwice: Warstwica[] = [
  {
    poziomMm: 100_000,
    pogrubiona: true,
    zamknieta: false,
    punkty: [
      [1000, 2000],
      [5000, 2500],
      [9000, 2000],
    ],
  },
  {
    poziomMm: 100_250,
    pogrubiona: false,
    zamknieta: false,
    punkty: [
      [1000, 6000],
      [9000, 6000],
    ],
  },
];
const geo = (): GeoportalPdf => {
  const g = przygotujGeoportalPdf({
    mozaika: { plan, jpeg: JPEG },
    warstwice,
    dataPobrania: '2026-11-12',
  });
  if (!g) throw new Error('brak danych');
  return g;
};
const dane = (p: Projekt, g?: GeoportalPdf | null) => ({
  projekt: p,
  zestaw: null,
  dataWydruku: '2026-11-12',
  ...(g === undefined ? {} : { geoportal: g }),
});
const teksty = (o: ReturnType<typeof opisRysunku>) =>
  o.prymitywy.flatMap((x) => (x.rodzaj === 'tekst' ? [x.tekst] : []));

const utf16 = (hex: string): string =>
  (hex.match(/.{4}/g) ?? []).map((c) => String.fromCharCode(parseInt(c, 16))).join('');

/** Tekst i treść strony 1 z PDF (ToUnicode osadzonych czcionek). */
async function odczytaj(bajty: Uint8Array): Promise<{ tekst: string; kod: string; wys: number }> {
  const dok = await PDFDocument.load(bajty);
  const strumien = (o: unknown): string => {
    const r = o instanceof PDFRef ? dok.context.lookup(o) : o;
    return r instanceof PDFRawStream
      ? Buffer.from(decodePDFRawStream(r).decode()).toString('latin1')
      : '';
  };
  const strona = dok.getPage(0);
  const fonty = strona.node.Resources()?.lookup(PDFName.of('Font'), PDFDict);
  const mapy = new Map<string, Map<number, string>>();
  for (const [nazwa, ref] of fonty?.entries() ?? []) {
    const cmap = strumien(dok.context.lookup(ref, PDFDict).get(PDFName.of('ToUnicode')));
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
  const kod = (tresc instanceof PDFArray ? tresc.asArray() : [tresc]).map(strumien).join('\n');
  let tekst = '';
  let biezacy = new Map<number, string>();
  for (const [, font, hex] of Array.from(kod.matchAll(/\/(\S+) [\d.]+ Tf|<([0-9a-f]+)> Tj/gi))) {
    if (font !== undefined) biezacy = mapy.get(font) ?? new Map();
    else if (hex !== undefined) {
      for (let i = 0; i < hex.length; i += 4) {
        tekst += biezacy.get(parseInt(hex.slice(i, i + 4), 16)) ?? '?';
      }
    }
  }
  return { tekst, kod, wys: strona.getHeight() };
}

describe('E11-06a: zdjęcie w PDF', () => {
  it.each([100, 200] as const)(
    'znacznik kafla leży w miejscu naLokalny ±0,5 mm papieru (1:%i)',
    async (skala) => {
      const p = projekt();
      const u = uklad(p, { skala });
      const bajty = await zbudujPdf(opisRysunku(dane(p, geo()), u), czcionki());
      const { kod, wys } = await odczytaj(bajty);
      // pdf-lib: `1 0 0 1 x y cm` (przesunięcie), potem `w 0 0 h 0 0 cm` (skala), `/Obraz Do`
      const m =
        /1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm\s+(?:1 0 0 1 0 0 cm\s+)?(-?[\d.]+) 0 0 (-?[\d.]+) 0 0 cm\s+(?:1 0 0 1 0 0 cm\s+)?\/\S+ Do/.exec(
          kod,
        ) ?? [];
      const [x0, y0, w, h] = m.slice(1).map(Number) as [number, number, number, number];
      expect(w).toBeGreaterThan(0);
      // znacznik: piksel (150, 50) kafla 200 × 200 = punkt EPSG:2180 origin + (10000, 10000)
      const lok = naLokalny([ORIGIN[0] + 10_000, ORIGIN[1] + 10_000], p.site);
      if (!lok.ok) throw new Error(lok.blad);
      const [px, py] = [150, 50];
      const papierX = (x0 + (px / 200) * w) / mmPapieruNaPunkty(1);
      const papierY = (wys - (y0 + (1 - py / 200) * h)) / mmPapieruNaPunkty(1);
      // oczekiwane niezależnie: środek obwiedni (5000, 5000) w środku pola rysunku
      const pole = poleRysunku(u);
      const ex = pole.x + pole.szerokosc / 2 + (lok.wartosc[0] - 5000) / skala;
      const ey = pole.y + pole.wysokosc / 2 - (lok.wartosc[1] - 5000) / skala;
      expect(Math.abs(papierX - ex)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(papierY - ey)).toBeLessThanOrEqual(0.5);
    },
  );

  it('obraz jest przycięty do pola rysunku (prymityw i operator clip W n w PDF)', async () => {
    const p = projekt();
    const u = uklad(p, { skala: 100 });
    const opis = opisRysunku(dane(p, geo()), u);
    const o = opis.prymitywy.find((x) => x.rodzaj === 'obraz');
    expect(o).toMatchObject({ przytnij: poleRysunku(u) });
    expect(o && o.rodzaj === 'obraz' && o.szerokosc).toBeCloseTo(200, 9); // 20 000 mm / 100
    const { kod } = await odczytaj(await zbudujPdf(opis, czcionki()));
    expect(kod).toMatch(/re\s+W\s+n/);
  });

  it('odcinki granicy 10 m nadal mierzą 100 mm ± 0,1 mm przy 1:100', async () => {
    const p = projekt();
    const bajty = await zbudujPdf(
      opisRysunku(dane(p, geo()), uklad(p, { skala: 100 })),
      czcionki(),
    );
    const { kod } = await odczytaj(bajty);
    const l = '(-?\\d+(?:\\.\\d+)?)';
    const re = new RegExp(`${l} ${l} m\\s+${l} ${l} l\\s+S`, 'g');
    const dl = [...kod.matchAll(re)].map((m) => {
      const [a, b, c, d] = m.slice(1).map(Number) as [number, number, number, number];
      return (Math.hypot(c - a, d - b) / 72) * 25.4;
    });
    expect(dl.filter((d) => Math.abs(d - 100) <= 0.1).length).toBeGreaterThanOrEqual(8);
  });
});

describe('E11-06a: teksty w PDF', () => {
  it('atrybucja z datą i oba zastrzeżenia (uldk) są w PDF odczytanym ponownie', async () => {
    const p = projekt();
    const bajty = await zbudujPdf(
      opisRysunku(dane(p, geo()), uklad(p, { skala: 100 })),
      czcionki(),
    );
    const { tekst } = await odczytaj(bajty);
    const t = tekst.replace(/\s/g, '');
    const ma = (s: string) => expect(t).toContain(s.replace(/\s/g, ''));
    ma('Ortofotomapa: Główny Urząd Geodezji i Kartografii');
    ma('NMT: Główny Urząd Geodezji i Kartografii');
    ma('pobrano 2026-11-12');
    ma('Rysunek poglądowy — nie jest projektem zagospodarowania działki');
    ma('Granica działki według danych EGiB (ULDK)');
    ma('Ukształtowanie terenu orientacyjne');
    ma('100,00 m'); // opis pogrubionej warstwicy: formatujM, 2 miejsca
  });

  it('zastrzeżenie granicy tylko przy source = uldk; teren tylko z warstwicami', () => {
    const p = projekt();
    const reczna: Projekt = { ...p, site: { ...p.site, source: 'manual' } };
    const bezWarstwic = przygotujGeoportalPdf({
      mozaika: { plan, jpeg: JPEG },
      dataPobrania: '2026-11-12',
    });
    const t = teksty(opisRysunku(dane(reczna, bezWarstwic), uklad(reczna))).join('\n');
    expect(t).toContain('Rysunek poglądowy');
    expect(t).not.toContain('Granica działki według danych EGiB');
    expect(t).not.toContain('Ukształtowanie terenu orientacyjne');
    expect(t).toContain('Ortofotomapa:');
    expect(t).not.toContain('NMT:');
  });

  it('wymiary boków z dokładnością 0,01 m (formatujM, 2 miejsca)', () => {
    const p = projekt();
    expect(teksty(opisRysunku(dane(p, geo()), uklad(p, { skala: 100 })))).toContain('10,00 m');
  });

  it('tabelka i pas atrybucji mieszczą się: pismo w kolumnie, pas na białym tle pod rysunkiem', async () => {
    const p = projekt();
    for (const arkusz of ['A4', 'A3'] as const) {
      const u = uklad(p, { skala: 100, arkusz });
      const opis = opisRysunku(dane(p, geo()), u);
      const yTab = u.wysokosc - MARGINES - TABLICZKA_WYS - WYSOKOSC_TABELKI;
      const lewe = opis.prymitywy.flatMap((x) =>
        x.rodzaj === 'tekst' && x.kotwica === 'lewo' ? [x] : [],
      );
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
      for (const x of lewe) {
        const mm = szer(x.tekst, x.rozmiar * (72 / 25.4)) / (72 / 25.4);
        expect(x.pozycja[0] + mm, x.tekst).toBeLessThanOrEqual(u.szerokosc - MARGINES);
        // tabelka: tekst w pasie tabelki; pas atrybucji: nad tabelką
        const wTabeli = x.pozycja[1] > yTab;
        if (wTabeli)
          expect(x.pozycja[1] + x.rozmiar / 2, x.tekst).toBeLessThan(yTab + WYSOKOSC_TABELKI);
        else expect(x.pozycja[1], x.tekst).toBeLessThan(yTab);
      }
      const pas = opis.prymitywy.find((x) => x.rodzaj === 'wielokat' && x.wypelnienie === 1);
      expect(pas).toBeDefined();
    }
  });
});

describe('E11-06a: warstwice w PDF', () => {
  it('pogrubiona grubsza od zwykłej; linie poza polem rysunku są przycinane', () => {
    const p = projekt();
    const u = uklad(p, { skala: 100 });
    const w: Warstwica[] = [
      {
        poziomMm: 1,
        pogrubiona: true,
        zamknieta: false,
        punkty: [
          [1000, 1000],
          [9000, 1000],
        ],
      },
      {
        poziomMm: 2,
        pogrubiona: false,
        zamknieta: false,
        punkty: [
          [1000, 2000],
          [9000, 2000],
        ],
      },
      {
        poziomMm: 3,
        pogrubiona: false,
        zamknieta: false,
        punkty: [
          [900_000, 0],
          [901_000, 0],
        ],
      },
    ];
    const g: GeoportalPdf = { ...geo(), mozaika: null, warstwice: w };
    const pole = poleRysunku(u);
    const linie = opisRysunku(dane(p, g), u).prymitywy.filter((x) => x.rodzaj === 'linia');
    const bez = opisRysunku(dane(p, null), u).prymitywy.filter((x) => x.rodzaj === 'linia');
    const nowe = linie.filter((l) => !bez.some((b) => JSON.stringify(b) === JSON.stringify(l)));
    const grubosci = nowe.flatMap((l) => (l.rodzaj === 'linia' ? [l.grubosc] : []));
    expect(Math.max(...grubosci)).toBeGreaterThan(Math.min(...grubosci));
    for (const l of linie) {
      if (l.rodzaj !== 'linia') continue;
      for (const q of [l.od, l.do]) {
        expect(q[0]).toBeGreaterThanOrEqual(-0.001);
        expect(q[0]).toBeLessThanOrEqual(u.szerokosc + 0.001);
        expect(q[1]).toBeLessThanOrEqual(u.wysokosc + 0.001);
      }
    }
    expect(nowe.length).toBe(2); // trzecia warstwica leży poza polem
    expect(pole.szerokosc).toBeGreaterThan(0);
  });

  it('przytnijOdcinek: wewnątrz, częściowo, poza, wzdłuż krawędzi', () => {
    const r = { x: 0, y: 0, szerokosc: 10, wysokosc: 10 };
    expect(przytnijOdcinek([1, 1], [9, 9], r)).toEqual([
      [1, 1],
      [9, 9],
    ]);
    expect(przytnijOdcinek([-5, 5], [5, 5], r)).toEqual([
      [0, 5],
      [5, 5],
    ]);
    expect(przytnijOdcinek([-5, -5], [-1, -1], r)).toBeNull();
    expect(przytnijOdcinek([-1, 11], [11, 11], r)).toBeNull();
    expect(przytnijOdcinek([0, 0], [0, 10], r)).toEqual([
      [0, 0],
      [0, 10],
    ]);
  });
});

describe('E11-06a: bez opcji PDF jak dziś', () => {
  it('brak geoportalu, null i puste dane dają te same prymitywy bez obrazu i pasa', () => {
    const p = projekt();
    const u = uklad(p, { skala: 100 });
    const a = opisRysunku(dane(p), u);
    const b = opisRysunku(dane(p, null), u);
    expect(b.prymitywy).toEqual(a.prymitywy);
    expect(a.prymitywy.some((x) => x.rodzaj === 'obraz')).toBe(false);
    expect(teksty(a).join('\n')).not.toContain('Rysunek poglądowy');
    expect(przygotujGeoportalPdf({ dataPobrania: '2026-11-12' })).toBeNull();
    expect(przygotujGeoportalPdf({ warstwice: [], dataPobrania: '2026-11-12' })).toBeNull();
  });
  it('z opcją prymitywy bazowe (obiekty, granica) są zachowane', () => {
    const p = projekt();
    const u = uklad(p, { skala: 100 });
    const bez = opisRysunku(dane(p), u).prymitywy.filter((x) => x.rodzaj === 'linia');
    const z = opisRysunku(dane(p, geo()), u).prymitywy;
    for (const l of bez.slice(0, 12)) expect(z).toContainEqual(l);
  });
});
