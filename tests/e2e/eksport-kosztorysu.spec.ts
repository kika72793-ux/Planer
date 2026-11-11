import { readFileSync } from 'node:fs';
import { expect, test, type Download, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

/*
 * E17-05c — przyciski eksportu w panelu „Kosztorys” na wzorcu `kosztorys-dom` (cennik i warianty
 * fikcyjne wstrzyknięte w teście): pobrane CSV kosztorysu, wydatków i budżetu = pliki wzorcowe z
 * E17-05a bajt w bajt (budżet na dzień 2027-09-01 — jak w teście jednostkowym; kosztorys policzony
 * z katalogiem mebli, a eksport czeka na jego wczytanie), PDF zaczyna się od
 * `%PDF-` i ma strony; ostrzeżenie RODO przed CSV wydatków; klawiatura i cele dotyku.
 */

const bajty = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url));
const wzor = (n: string) => bajty(n).toString('utf8');
const PROJEKT = wzor('kosztorys-dom.planer.json');
const CENNIK: unknown = JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json'));
const WARIANTY: unknown = JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json'));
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
/** Dzień harmonogramu, dla którego policzono `kosztorys-dom.budzet.csv`. */
const DZIEN = '2027-09-01';

async function otworz(page: Page, wzorzec = true) {
  await page.clock.setFixedTime(new Date(`${DZIEN}T12:00:00`));
  await page.addInitScript(
    (d) => {
      (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
    },
    { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (wzorzec) {
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: 'kosztorys-dom.planer.json',
      mimeType: 'application/json',
      buffer: Buffer.from(PROJEKT),
    });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  } else {
    await page.getByTestId('kosztorys').getByRole('button', { name: 'Utwórz kosztorys' }).click();
  }
  await expect(eksport(page)).toBeVisible();
}

const eksport = (page: Page) => page.getByTestId('kosztorys').getByTestId('eksport-kosztorysu');
const przycisk = (page: Page, nazwa: string) =>
  eksport(page).getByRole('button', { name: nazwa, exact: true });
const tresc = async (d: Download) => readFileSync((await d.path()) ?? '');

async function pobierz(page: Page, nazwa: string): Promise<Download> {
  const pobieranie = page.waitForEvent('download');
  await przycisk(page, nazwa).click();
  return pobieranie;
}

test('CSV kosztorysu = plik wzorcowy bajt w bajt; nazwa kosztorys-<projekt>-<data>.csv', async ({
  page,
}) => {
  await otworz(page);
  // Pierwsze pobranie, bez ponawiania: przycisk czeka na katalog mebli, więc plik od razu = wzorzec.
  const d = await pobierz(page, 'Pobierz CSV: kosztorys');
  expect(d.suggestedFilename()).toMatch(/^kosztorys-[\w.-]+-2027-09-01\.csv$/);
  expect((await tresc(d)).equals(bajty('kosztorys-dom.kosztorys.csv'))).toBe(true);
  await expect(eksport(page).getByTestId('stan-eksportu')).toContainText('Zapisano kosztorys-');
});

test('eksport wyłączony, dopóki wczytuje się katalog mebli (projekt z meblami)', async ({
  page,
}) => {
  let zwolnij = () => {};
  const wstrzymany = new Promise<void>((r) => (zwolnij = r));
  // Chunk danych katalogu (`@dane/meble/katalog.json`) — przytrzymany do chwili sprawdzenia.
  await page.route(/\/assets\/katalog-[\w-]+\.js$/, async (route) => {
    await wstrzymany;
    await route.continue();
  });
  await otworz(page);
  for (const nazwa of ['Pobierz CSV: kosztorys', 'Pobierz CSV: budżet', 'Pobierz PDF']) {
    await expect(przycisk(page, nazwa)).toBeDisabled();
  }
  await expect(eksport(page).getByTestId('eksport-czeka')).toContainText('katalog mebli');
  zwolnij();
  await expect(przycisk(page, 'Pobierz CSV: kosztorys')).toBeEnabled();
  await expect(eksport(page).getByTestId('eksport-czeka')).toHaveCount(0);
  const d = await pobierz(page, 'Pobierz CSV: kosztorys');
  expect((await tresc(d)).equals(bajty('kosztorys-dom.kosztorys.csv'))).toBe(true);
});

test('CSV wydatków: ostrzeżenie RODO (Anuluj nie pobiera), po zgodzie plik = wzorzec', async ({
  page,
}) => {
  await otworz(page);
  let pobrano = 0;
  page.on('download', () => pobrano++);
  await przycisk(page, 'Pobierz CSV: wydatki').click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('RODO');
  await expect(okno).toContainText('wydatków');
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  await expect(okno).toBeHidden();
  await expect(przycisk(page, 'Pobierz CSV: wydatki')).toBeFocused();
  expect(pobrano).toBe(0);

  await przycisk(page, 'Pobierz CSV: wydatki').click();
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz plik' }).click();
  const d = await pobieranie;
  expect(d.suggestedFilename()).toMatch(/^kosztorys-[\w.-]+-2027-09-01-wydatki\.csv$/);
  expect((await tresc(d)).equals(bajty('kosztorys-dom.wydatki.csv'))).toBe(true);
});

test('CSV budżetu = plik wzorcowy bajt w bajt (dzień 2027-09-01)', async ({ page }) => {
  await otworz(page);
  const d = await pobierz(page, 'Pobierz CSV: budżet');
  expect(d.suggestedFilename()).toMatch(/^kosztorys-[\w.-]+-2027-09-01-budzet\.csv$/);
  expect((await tresc(d)).equals(bajty('kosztorys-dom.budzet.csv'))).toBe(true);
});

test('PDF: zaczyna się od %PDF-, ma strony, nazwa kosztorys-<projekt>-<data>.pdf', async ({
  page,
}) => {
  await otworz(page);
  const d = await pobierz(page, 'Pobierz PDF');
  expect(d.suggestedFilename()).toMatch(/^kosztorys-[\w.-]+-2027-09-01\.pdf$/);
  const plik = await tresc(d);
  expect(plik.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect((await PDFDocument.load(plik)).getPageCount()).toBeGreaterThan(1);
  await expect(eksport(page).getByTestId('stan-eksportu')).toContainText('.pdf');
});

test('bez wydatków: CSV wydatków pobiera się od razu (bez ostrzeżenia), sam nagłówek', async ({
  page,
}) => {
  await otworz(page, false);
  const d = await pobierz(page, 'Pobierz CSV: wydatki');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  const tekst = (await tresc(d)).toString('utf8');
  expect(tekst.charCodeAt(0)).toBe(0xfeff);
  expect(tekst.trimEnd().split('\r\n')).toHaveLength(1);
  expect(d.suggestedFilename()).toBe('kosztorys-projekt-2027-09-01-wydatki.csv');
});

test('klawiatura: przyciski w regionie „Eksport kosztorysu”, Enter pobiera', async ({ page }) => {
  await otworz(page);
  await expect(
    page.getByTestId('kosztorys').getByRole('region', { name: 'Eksport kosztorysu' }),
  ).toBeVisible();
  const p = przycisk(page, 'Pobierz CSV: kosztorys');
  await p.focus();
  await expect(p).toBeFocused();
  const pobieranie = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  expect((await pobieranie).suggestedFilename()).toMatch(/\.csv$/);
});

test('telefon: cele dotyku przycisków eksportu ≥ 44 px', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await otworz(page);
  for (const p of await eksport(page).getByRole('button').all()) {
    await p.scrollIntoViewIfNeeded();
    const b = await p.boundingBox();
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(b?.width ?? 0).toBeGreaterThanOrEqual(44);
  }
});
