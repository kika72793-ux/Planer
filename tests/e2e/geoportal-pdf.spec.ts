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
import { expect, test, type Page } from '@playwright/test';

/*
 * E11-06b: opcja „Dołącz zdjęcie i warstwice” w eksporcie PDF (domyślnie wyłączona; dane tylko z pamięci
 * przeglądarki). Odpowiedzi /api/gis z fikstur, żadnych prawdziwych hostów.
 */

const KAFEL = readFileSync('tests/fikstury/gis/kafel-a.jpg');
const ZRODLA = JSON.parse(readFileSync('dane/gis/zrodla.json', 'utf8')) as {
  zrodla: { id: string; atrybucja: string }[];
  zastrzezeniaPdf: { rysunek: string; terenOrientacyjny: string };
};
const dzisiaj = () => new Date().toISOString().slice(0, 10);
const atrybucja = (id: string) =>
  (ZRODLA.zrodla.find((z) => z.id === id)?.atrybucja ?? '').replaceAll('{dataPobrania}', dzisiaj());
const bez = (t: string) => t.replace(/\s+/g, '');

const DZIALKA = {
  ok: true,
  dzialka: {
    teryt: '146501_8.0101.12',
    geometriaWkt:
      'POLYGON((500000 400000,500020 400000,500020 400030,500000 400030,500000 400000))',
    srid: 2180,
    numer: '12',
    obreb: '0101',
    gmina: 'Przykładowa',
    powiat: 'przykładowy',
    wojewodztwo: 'mazowieckie',
  },
};

async function podlacz(page: Page) {
  const inne: string[] = [];
  page.on('request', (r) => {
    if (/\.gov\.pl/.test(new URL(r.url()).hostname)) inne.push(r.url());
  });
  await page.route('**/api/uldk**', (r) => r.fulfill({ json: DZIALKA }));
  await page.route('**/api/gis**', (r) => {
    const q = new URL(r.request().url()).searchParams;
    if (q.get('usluga') === 'orto') return r.fulfill({ contentType: 'image/jpeg', body: KAFEL });
    const e0 = Math.round(Number(q.get('e0')) * 1000);
    const n0 = Math.round(Number(q.get('n0')) * 1000);
    const krok = Math.round(Number(q.get('krok')) * 1000);
    const [k, w] = [Number(q.get('kolumny')), Number(q.get('wiersze'))];
    const h: number[] = [];
    for (let j = 0; j < w; j++) {
      for (let i = 0; i < k; i++) h.push(150_000 + (e0 + i * krok - 500_000_000) / 10);
    }
    return r.fulfill({
      json: {
        ok: true,
        siatka: {
          e0Mm: e0,
          n0Mm: n0,
          krokMm: krok,
          kolumny: k,
          wiersze: w,
          h,
          uklad: 'PL-EVRF2007-NH',
        },
      },
    });
  });
  return inne;
}

async function otworz(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

async function zaimportuj(page: Page) {
  const pole = page.getByLabel('Identyfikator działki');
  await pole.focus();
  await pole.fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await page.getByRole('button', { name: 'Importuj granicę' }).click();
  await expect(page.getByText('Granica zaimportowana')).toBeVisible();
}

async function pobierzDane(page: Page) {
  const panel = page.getByRole('region', { name: 'Zdjęcie i teren z geoportalu' });
  await panel.scrollIntoViewIfNeeded();
  await panel.getByRole('button', { name: 'Pobierz zdjęcie i teren' }).click();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
}

const eksport = (page: Page) => page.getByTestId('panel-eksportu-pdf');
async function otworzEksport(page: Page) {
  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  await expect(eksport(page)).toBeVisible();
}

/** Tekst stron PDF: strumienie treści + mapy ToUnicode osadzonych czcionek. */
async function tekstPdf(bajty: Buffer): Promise<string> {
  const dok = await PDFDocument.load(bajty);
  const utf16 = (hex: string) =>
    (hex.match(/.{4}/g) ?? []).map((c) => String.fromCharCode(parseInt(c, 16))).join('');
  const strumien = (o: unknown): string => {
    const r = o instanceof PDFRef ? dok.context.lookup(o) : o;
    return r instanceof PDFRawStream
      ? Buffer.from(decodePDFRawStream(r).decode()).toString('latin1')
      : '';
  };
  let wszystko = '';
  for (const strona of dok.getPages()) {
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
    let biezacy = new Map<number, string>();
    for (const [, font, hex] of Array.from(kod.matchAll(/\/(\S+) [\d.]+ Tf|<([0-9a-f]+)> Tj/gi))) {
      if (font !== undefined) biezacy = mapy.get(font) ?? new Map();
      else if (hex !== undefined) {
        for (let i = 0; i < hex.length; i += 4) {
          wszystko += biezacy.get(parseInt(hex.slice(i, i + 4), 16)) ?? '?';
        }
      }
    }
  }
  return wszystko;
}

async function pobierzPdf(page: Page): Promise<Buffer> {
  const pobranie = page.waitForEvent('download');
  await eksport(page).getByRole('button', { name: 'Pobierz PDF' }).click();
  return readFileSync((await (await pobranie).path()) ?? '');
}

test('PDF: z opcją zawiera atrybucję i zastrzeżenia oraz obraz, bez opcji — bez nich', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Pobieranie sprawdzamy na desktopie.');
  const inne = await podlacz(page);
  await otworz(page);
  await zaimportuj(page);
  await pobierzDane(page);
  await otworzEksport(page);

  const opcja = eksport(page).getByLabel('Dołącz zdjęcie i warstwice');
  await expect(opcja).toBeEnabled();
  await expect(opcja).not.toBeChecked(); // domyślnie wyłączona

  const bezOpcji = await pobierzPdf(page);
  const tekstBez = bez(await tekstPdf(bezOpcji));
  expect(tekstBez).not.toContain(bez(ZRODLA.zastrzezeniaPdf.rysunek));
  expect(tekstBez).not.toContain(bez(atrybucja('orto')));
  const obrazyBez = (await PDFDocument.load(bezOpcji)).context
    .enumerateIndirectObjects()
    .filter(
      ([, o]) =>
        o instanceof PDFRawStream && /Image/.test(String(o.dict.get(PDFName.of('Subtype')))),
    ).length;

  await opcja.check();
  const zOpcja = await pobierzPdf(page);
  const tekst = bez(await tekstPdf(zOpcja));
  expect(tekst).toContain(bez(atrybucja('orto')));
  expect(tekst).toContain(bez(atrybucja('nmt')));
  expect(tekst).toContain(bez(ZRODLA.zastrzezeniaPdf.rysunek));
  expect(tekst).toContain(bez(ZRODLA.zastrzezeniaPdf.terenOrientacyjny));
  const obrazyZ = (await PDFDocument.load(zOpcja)).context
    .enumerateIndirectObjects()
    .filter(
      ([, o]) =>
        o instanceof PDFRawStream && /Image/.test(String(o.dict.get(PDFName.of('Subtype')))),
    ).length;
  expect(obrazyZ).toBeGreaterThan(obrazyBez);
  expect(inne).toEqual([]);
});

test('PDF offline: dane z pamięci wystarczają, eksport z opcją działa bez sieci', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Pobieranie sprawdzamy na desktopie.');
  // PWA (E5-03): w buildzie e2e service worker działa po `planer-sw=1`; czcionki PDF trzyma jego cache.
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
  await podlacz(page);
  await otworz(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await zaimportuj(page);
  await pobierzDane(page);
  // pierwszy eksport z siecią: kawałek i czcionki PDF trafiają do cache
  await otworzEksport(page);
  await pobierzPdf(page);
  await eksport(page).getByRole('button', { name: 'Zamknij' }).click();
  await context.setOffline(true);
  await otworzEksport(page);
  const opcja = eksport(page).getByLabel('Dołącz zdjęcie i warstwice');
  await expect(opcja).toBeEnabled();
  await opcja.check();
  const tekst = bez(await tekstPdf(await pobierzPdf(page)));
  expect(tekst).toContain(bez(atrybucja('orto')));
  await context.setOffline(false);
});

test('bez danych w pamięci: opcja nieaktywna z wyjaśnieniem (działka z ULDK i działka ręczna)', async ({
  page,
}) => {
  await podlacz(page);
  await otworz(page);
  await otworzEksport(page);
  const opcja = eksport(page).getByLabel('Dołącz zdjęcie i warstwice');
  await expect(opcja).toBeDisabled();
  await expect(page.getByTestId('pdf-geoportal-opis')).toHaveText(
    'Zaimportuj granicę z ULDK, żeby dołączyć zdjęcie i warstwice do PDF.',
  );
  await eksport(page).getByRole('button', { name: 'Zamknij' }).click();
  await zaimportuj(page);
  await otworzEksport(page);
  await expect(page.getByTestId('pdf-geoportal-opis')).toContainText(
    'Brak zapisanych danych geoportalu',
  );
  await expect(opcja).toBeDisabled();
  await expect(opcja).not.toBeChecked();
});

test('wyłącznik: brak opcji w eksporcie', async ({ page }) => {
  await page.addInitScript(() => {
    (
      window as unknown as { __PLANER_GEOPORTAL_WLACZONY__: boolean }
    ).__PLANER_GEOPORTAL_WLACZONY__ = false;
  });
  await podlacz(page);
  await otworz(page);
  await otworzEksport(page);
  await expect(eksport(page).getByLabel('Dołącz raport zgodności')).toBeVisible();
  await expect(eksport(page).getByLabel('Dołącz zdjęcie i warstwice')).toHaveCount(0);
});
