import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { tekstPdf } from './tekstPdf';
import { klikNaglowka } from './naglowek';

/*
 * E18-02f — eksport i plik bazy cen w panelu „Kosztorys” na wzorcu `ceny-dom` (cennik i materiały
 * FIKCYJNE wstrzyknięte przez `window.__PLANER_KOSZTORYS__`, przedmiar przez `__PLANER_ZAKUPY__`,
 * tylko w trybie e2e). CSV = pliki wzorcowe z 02d; PDF; zapis bazy z projektu A → wczytanie w pustym
 * projekcie B (porównanie i historia cen identyczne), ponowne wczytanie, jedno „Cofnij”, migawka
 * w Historii wersji, plik błędny.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const CENNIK: unknown = JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json'));
const WARIANTY: unknown = JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json'));
const MATERIALY: unknown = JSON.parse(wzor('ceny-dom.materialy-fikcyjne.json'));
const WEJSCIE = JSON.parse(wzor('ceny-dom.zakupy-wejscie.json')) as {
  pozycje: { element: string; miary: Record<string, number> }[];
  purchases: Record<string, unknown>;
};
const ZALOZENIA = {
  id: 'zalozenia-testowe',
  wersja: '0.1.0',
  zweryfikowane: false,
  uwaga: 'Założenia testowe.',
  lawaSzerokoscMm: 500,
  lawaWysokoscMm: 300,
  scianaFundamentowaGruboscMm: 250,
  scianaFundamentowaWysokoscMm: 600,
  gruboscScianBudynkowMm: 250,
};

const lista = (page: Page) => page.getByTestId('lista-zakupow');
const plik = (page: Page) => page.getByTestId('plik-cen');

async function przygotuj(page: Page, dzien: string) {
  await page.clock.setFixedTime(new Date(`${dzien}T12:00:00`));
  await page.addInitScript(
    (d) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_KOSZTORYS__ = d.podmiana;
      w.__PLANER_ZAKUPY__ = { przedmiar: d.przedmiar };
    },
    {
      podmiana: { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY, materialy: MATERIALY },
      przedmiar: WEJSCIE.pozycje.map((p, i) => ({
        klucz: `wzorzec/${p.element}/${i}`,
        element: p.element,
        obiektId: 'wzorzec',
        dopasowanie: {},
        miary: p.miary,
        opis: 'wzorzec',
        ostrzezenia: [],
      })),
    },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

/** Projekt A: wzorzec `ceny-dom` (z decyzjami zakupowymi albo bez). */
async function otworzA(page: Page, dzien: string, zDecyzjami: boolean) {
  const projekt = JSON.parse(wzor('ceny-dom.planer.json')) as {
    costs: { purchases?: unknown; vatRates?: unknown };
  };
  if (zDecyzjami) projekt.costs.purchases = WEJSCIE.purchases;
  else {
    // Stawki VAT to ustawienie projektu, nie część pliku cen — bez nich A i B liczą tak samo.
    delete projekt.costs.purchases;
    projekt.costs.vatRates = {};
  }
  await przygotuj(page, dzien);
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'ceny-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(projekt)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await expect(lista(page).getByRole('heading', { name: 'Lista zakupów' })).toBeVisible();
}

/** Projekt B: pusty, z samym kosztorysem. */
async function otworzB(browser: Browser, dzien: string) {
  const kontekst = await browser.newContext();
  const page = await kontekst.newPage();
  await przygotuj(page, dzien);
  await page.getByRole('button', { name: 'Utwórz kosztorys' }).click();
  await expect(plik(page)).toBeVisible();
  return page;
}

async function pobierz(page: Page, przycisk: string) {
  const czeka = page.waitForEvent('download');
  await page.getByRole('button', { name: przycisk }).click();
  const d = await czeka;
  const bajty = readFileSync((await d.path()) ?? '');
  return { nazwa: d.suggestedFilename(), bajty, tekst: bajty.toString('utf8') };
}

const wybierzPlik = (page: Page, nazwa: string, tresc: string) =>
  page.getByTestId('wybor-pliku-cen').setInputFiles({
    name: nazwa,
    mimeType: 'application/json',
    buffer: Buffer.from(tresc),
  });

test('CSV listy, porównania i historii cen = pliki wzorcowe z 02d, nazwy zakupy-<projekt>-<data>', async ({
  page,
}) => {
  await otworzA(page, '2026-06-01', true);
  const zakupy = await pobierz(page, 'Pobierz CSV: lista zakupów');
  expect(zakupy.nazwa).toMatch(/^zakupy-[\w.-]+-2026-06-01\.csv$/);
  expect(zakupy.tekst).toBe(wzor('ceny-dom.zakupy.csv'));
  const notowania = await pobierz(page, 'Pobierz CSV: historia cen');
  expect(notowania.nazwa).toMatch(/^zakupy-[\w.-]+-2026-06-01-notowania\.csv$/);
  expect(notowania.tekst).toBe(wzor('ceny-dom.notowania.csv'));
  await expect(lista(page).getByTestId('stan-csv-zakupow')).toContainText('Zapisano zakupy-');
});

test('CSV porównania cen = plik wzorcowy (ceny nieaktualne pominięte)', async ({ page }) => {
  await otworzA(page, '2026-08-01', true);
  const por = await pobierz(page, 'Pobierz CSV: porównanie cen');
  expect(por.nazwa).toMatch(/^zakupy-[\w.-]+-2026-08-01-porownanie\.csv$/);
  expect(por.tekst).toBe(wzor('ceny-dom.porownanie.csv'));
});

test('zapis bazy z A → wczytanie w pustym B: te same ceny; ponowne wczytanie „dodano 0”; Cofnij; migawka', async ({
  page,
  browser,
}) => {
  await otworzA(page, '2026-08-01', false);
  const baza = await pobierz(page, 'Zapisz bazę cen');
  expect(baza.nazwa).toMatch(/^zakupy-[\w.-]+-2026-08-01\.ceny\.json$/);
  expect(baza.tekst.startsWith('{\n  "format": "planer-ceny"')).toBe(true);
  const porA = (await pobierz(page, 'Pobierz CSV: porównanie cen')).tekst;
  const histA = (await pobierz(page, 'Pobierz CSV: historia cen')).tekst;

  const b = await otworzB(browser, '2026-08-01');
  await expect(b.getByTestId('sklep')).toHaveCount(0);
  await b.getByRole('button', { name: 'Wczytaj bazę cen' }).focus();
  await wybierzPlik(b, 'baza.ceny.json', baza.tekst);
  const okno = b.getByRole('alertdialog');
  await expect(okno).toContainText('Dodano');
  await expect(okno).toContainText('pominięto 0');
  await okno.getByRole('button', { name: 'Wczytaj', exact: true }).click();
  await expect(plik(b).getByTestId('stan-pliku-cen')).toContainText('pominięto 0');
  await expect(b.getByTestId('sklep').first()).toBeVisible();
  expect((await pobierz(b, 'Pobierz CSV: porównanie cen')).tekst).toBe(porA);
  expect((await pobierz(b, 'Pobierz CSV: historia cen')).tekst).toBe(histA);
  expect((await pobierz(b, 'Zapisz bazę cen')).tekst).toBe(baza.tekst);

  // Ponowne wczytanie: nic do dodania, bez okna i bez nowej zmiany.
  await wybierzPlik(b, 'baza.ceny.json', baza.tekst);
  await expect(plik(b).getByTestId('stan-pliku-cen')).toContainText('Dodano 0');
  await expect(b.getByRole('alertdialog')).toHaveCount(0);

  // Jedno „Cofnij” usuwa cały import; migawka jest w historii wersji.
  await b.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(b.getByTestId('sklep')).toHaveCount(0);
  await klikNaglowka(b, 'Historia wersji');
  await expect(b.getByRole('region', { name: 'Historia wersji' })).toContainText(
    'Przed importem cen',
  );
  await b.context().close();
});

test('anulowanie i plik błędny: komunikat, projekt bez zmian', async ({ page, browser }) => {
  await otworzA(page, '2026-08-01', false);
  const baza = await pobierz(page, 'Zapisz bazę cen');
  const b = await otworzB(browser, '2026-08-01');
  await b.getByRole('button', { name: 'Wczytaj bazę cen' }).focus();

  await wybierzPlik(b, 'baza.ceny.json', baza.tekst);
  await b.getByRole('alertdialog').getByRole('button', { name: 'Anuluj' }).click();
  await expect(b.getByTestId('sklep')).toHaveCount(0);

  await wybierzPlik(b, 'zly.ceny.json', '{ to nie jest json');
  await expect(plik(b).getByTestId('stan-pliku-cen')).toContainText('Nie wczytano');
  await expect(plik(b).getByTestId('bledy-pliku-cen')).toContainText('JSON');
  await wybierzPlik(b, 'obcy.ceny.json', JSON.stringify({ format: 'planer-projekt', version: 1 }));
  await expect(plik(b).getByTestId('stan-pliku-cen')).toContainText('Nie wczytano');
  await expect(b.getByRole('alertdialog')).toHaveCount(0);
  await expect(b.getByTestId('sklep')).toHaveCount(0);
  await b.context().close();
});

test('PDF listy zakupów: nagłówek %PDF- i co najmniej jedna strona', async ({ page }) => {
  await otworzA(page, '2026-06-01', true);
  const d = await pobierz(page, 'Pobierz PDF: lista zakupów');
  expect(d.nazwa).toMatch(/^lista-zakupow-[\w.-]+-2026-06-01\.pdf$/);
  expect(d.bajty.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect((await tekstPdf(d.bajty)).length).toBeGreaterThan(0);
  expect((await PDFDocument.load(d.bajty)).getPageCount()).toBeGreaterThan(0);
});
