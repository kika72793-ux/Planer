import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/*
 * E20-04a (ADR-048) — zdjęcia z aparatu w notatniku budowy (profile `telefon` i `tablet`).
 * Pliki ze skryptu `tests/wzorcowe/zdjecia/generuj.mjs` (syntetyczny EXIF: orientacja 6, fikcyjny GPS).
 */
const GENERATOR = join(process.cwd(), 'tests/wzorcowe/zdjecia/generuj.mjs');

interface Generator {
  zrobJpeg(o: { szerokosc: number; wysokosc: number; orientacja?: number }): Buffer;
  zrobHeic(): Buffer;
}

const generator = async (): Promise<Generator> =>
  (await import(pathToFileURL(GENERATOR).href)) as Generator;

const notatnik = (page: Page) => page.getByTestId('notatnik-budowy');
const formularz = (page: Page) => notatnik(page).getByTestId('formularz-wpisu');

async function otworz(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('plan-budowy').getByRole('button', { name: 'Utwórz plan budowy' }).click();
  await expect(formularz(page)).toBeVisible();
}

const cofnij = (page: Page) =>
  page.getByRole('button', { name: /^Cofnij/ }).evaluate((e) => e.outerHTML);

const plikAparatu = (page: Page) => formularz(page).getByTestId('zdjecie-aparat');

/** Zdjęcia zapisane w IndexedDB: wymiary po zdekodowaniu i obecność metadanych w bajtach. */
async function zapisane(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, blad) => {
      const r = indexedDB.open('planer-dzialki-zdjecia');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => blad(r.error);
    });
    if (!db.objectStoreNames.contains('zdjecia')) return [];
    const wpisy = await new Promise<{ obraz: Blob; miniatura: Blob; dodano: string }[]>(
      (ok, blad) => {
        const r = db.transaction('zdjecia').objectStore('zdjecia').getAll();
        r.onsuccess = () => ok(r.result);
        r.onerror = () => blad(r.error);
      },
    );
    const wynik = [];
    for (const w of wpisy) {
      const bajty = new Uint8Array(await w.obraz.arrayBuffer());
      const tekst = Array.from(bajty, (b) => String.fromCharCode(b)).join('');
      const bmp = await createImageBitmap(w.obraz);
      const mini = await createImageBitmap(w.miniatura);
      wynik.push({
        szerokosc: bmp.width,
        wysokosc: bmp.height,
        miniSzerokosc: mini.width,
        miniWysokosc: mini.height,
        exif: tekst.includes('Exif'),
        gps: tekst.includes('GPS'),
        typ: w.obraz.type,
      });
    }
    return wynik;
  });
}

test('przycisk „Zrób zdjęcie” ma capture i cel dotyku ≥ 44 px', async ({ page }) => {
  await otworz(page);
  const przycisk = formularz(page).getByRole('button', { name: 'Zrób zdjęcie' });
  const ramka = await przycisk.boundingBox();
  expect(ramka?.height).toBeGreaterThanOrEqual(44);
  expect(ramka?.width).toBeGreaterThanOrEqual(44);
  await expect(plikAparatu(page)).toHaveAttribute('capture', 'environment');
  await expect(plikAparatu(page)).toHaveAttribute('accept', 'image/*');
});

test('JPEG 4000 × 3000 z orientacją 6 → zapisane 1536 × 2048, miniatura pionowa, bez Exif i GPS', async ({
  page,
}) => {
  const g = await generator();
  const zrodlo = g.zrobJpeg({ szerokosc: 4000, wysokosc: 3000, orientacja: 6 });
  // Sanity: plik źródłowy naprawdę niesie metadane, których zapisany blob ma nie mieć.
  expect(zrodlo.includes('Exif')).toBe(true);
  expect(zrodlo.includes('GPS')).toBe(true);

  await otworz(page);
  await plikAparatu(page).setInputFiles({
    name: 'IMG_0001.jpg',
    mimeType: 'image/jpeg',
    buffer: zrodlo,
  });
  const miniatura = formularz(page).getByTestId('miniatura');
  await expect(miniatura).toBeVisible();
  const [z] = await zapisane(page);
  expect(z).toMatchObject({ szerokosc: 1536, wysokosc: 2048, exif: false, gps: false });
  expect(z?.miniWysokosc).toBeGreaterThan(z?.miniSzerokosc ?? 0);
  const [sz, wys] = await miniatura.evaluate((e: HTMLImageElement) => [
    e.naturalWidth,
    e.naturalHeight,
  ]);
  expect(wys).toBeGreaterThan(sz ?? 0);
});

test('8000 × 6000 → dłuższy bok 2048, bez błędu', async ({ page }) => {
  const g = await generator();
  await otworz(page);
  await plikAparatu(page).setInputFiles({
    name: 'duze.jpg',
    mimeType: 'image/jpeg',
    buffer: g.zrobJpeg({ szerokosc: 8000, wysokosc: 6000 }),
  });
  await expect(formularz(page).getByTestId('miniatura')).toBeVisible();
  await expect(notatnik(page).getByRole('alert')).toHaveCount(0);
  const [z] = await zapisane(page);
  expect(z).toMatchObject({ szerokosc: 2048, wysokosc: 1536, exif: false, gps: false });
});

test('plik HEIC (niedekodowalny) → komunikat, wpis bez zdjęcia, 0 operacji', async ({ page }) => {
  const g = await generator();
  await otworz(page);
  const przed = await cofnij(page);
  await formularz(page)
    .getByTestId('zdjecie-plik')
    .setInputFiles({ name: 'IMG_0002.heic', mimeType: 'image/heic', buffer: g.zrobHeic() });
  await expect(notatnik(page).getByRole('alert')).toHaveText(
    'Nie udało się odczytać zdjęcia. Ustaw w aparacie format JPEG albo wybierz inne zdjęcie.',
  );
  await expect(formularz(page).getByTestId('miniatura')).toHaveCount(0);
  expect(await cofnij(page)).toBe(przed);

  await formularz(page).getByLabel('Treść wpisu').fill('Wpis po nieudanym zdjęciu');
  await formularz(page).getByRole('button', { name: 'Dodaj wpis' }).click();
  const wpis = notatnik(page).getByTestId('wpis').first();
  await expect(wpis).toContainText('Wpis po nieudanym zdjęciu');
  await expect(wpis.getByTestId('miniatura')).toHaveCount(0);
  expect(await zapisane(page)).toHaveLength(0);
});

test('QuotaExceededError przy zapisie → komunikat, projekt bez zmian', async ({ page }) => {
  const g = await generator();
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a: [unknown, IDBValidKey?]) {
      if (this.name === 'zdjecia') throw new DOMException('pełno', 'QuotaExceededError');
      return put.apply(this, a);
    };
  });
  await otworz(page);
  const przed = await cofnij(page);
  await plikAparatu(page).setInputFiles({
    name: 'a.jpg',
    mimeType: 'image/jpeg',
    buffer: g.zrobJpeg({ szerokosc: 800, wysokosc: 600 }),
  });
  await expect(notatnik(page).getByRole('alert')).toHaveText(
    'Brak miejsca na zdjęcia w przeglądarce — usuń stare albo zapisz projekt do pliku.',
  );
  await expect(formularz(page).getByTestId('miniatura')).toHaveCount(0);
  expect(await cofnij(page)).toBe(przed);
});

test('5 zdjęć naraz → 5 miniatur w kolejności wyboru', async ({ page }) => {
  const g = await generator();
  await otworz(page);
  const wysokosci = [200, 300, 400, 500, 600];
  await formularz(page)
    .getByTestId('zdjecie-plik')
    .setInputFiles(
      wysokosci.map((wysokosc, i) => ({
        name: `z${i}.jpg`,
        mimeType: 'image/jpeg',
        buffer: g.zrobJpeg({ szerokosc: 800, wysokosc }),
      })),
    );
  const miniatury = formularz(page).getByTestId('miniatura');
  await expect(miniatury).toHaveCount(5);
  // Miniatura 320 px szerokości: wysokość = 320 · wysokosc / 800.
  const atrybuty = await miniatury.evaluateAll((l) => l.map((e) => e.getAttribute('height')));
  expect(atrybuty).toEqual(wysokosci.map((w) => String(Math.round((320 * w) / 800))));
});

test('plik zdjęcia z generatora ma dokładnie jeden segment Exif (kontrola odczytu)', () => {
  const sciezka = mkdtempSync(join(tmpdir(), 'zdjecia-'));
  execFileSync('node', [GENERATOR, sciezka]);
  const bajty = readFileSync(join(sciezka, 'orientacja6-4000x3000.jpg'));
  expect(bajty.toString('latin1').split('Exif').length - 1).toBe(1);
});
