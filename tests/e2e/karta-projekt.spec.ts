import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';
import { tekstStronPdf } from './tekstPdf';

/*
 * E21-06c (ADR-050 p. 9) — karta „Projekt”: nazwa, inwestor, adres, autor, rewizja. Jedno pole = jedna
 * operacja `setProjectInfo`; nazwa w tytule karty przeglądarki, nazwie pliku i tabliczce PDF; ostrzeżenie
 * RODO przy „Zapisz plik” wymienia inwestora i adres. Bez `info` — nazwy plików jak dotąd.
 */

async function start(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

async function otworzKarte(page: Page) {
  const karta = page.getByTestId('karta-projektu');
  await karta.locator('summary').click();
  await expect(karta.getByTestId('karta-projekt')).toBeVisible();
  return karta;
}

async function wpisz(page: Page, etykieta: string, tekst: string) {
  const pole = page.getByTestId('karta-projektu').getByLabel(etykieta, { exact: true });
  await pole.fill(tekst);
  await pole.press('Enter');
}

test('karta „Projekt”: nazwa i inwestor → tytuł, PDF, przeładowanie, jedno „Cofnij”, RODO', async ({
  page,
}) => {
  await start(page);
  await expect(page).toHaveTitle('Planer Działki');
  await otworzKarte(page);
  await wpisz(page, 'Nazwa projektu', 'Dom Łukasza');
  await wpisz(page, 'Inwestor', 'Jan Kowalski');
  await wpisz(page, 'Adres inwestycji', 'ul. Polna 1, Łódź');
  await expect(page).toHaveTitle('Dom Łukasza — Planer Działki');

  // PDF: nazwa pliku z transliteracją, a nazwa na tabliczce każdego arkusza.
  await klikNaglowka(page, 'Eksport PDF');
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel).toBeVisible();
  const pobranie = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Pobierz PDF' }).click();
  const plik = await pobranie;
  expect(plik.suggestedFilename()).toBe('dzialka-Dom_Lukasza-1-200.pdf');
  const strony = await tekstStronPdf(readFileSync(await plik.path()));
  expect(strony.length).toBeGreaterThan(0);
  for (const s of strony) expect(s).toContain('Dom Łukasza');
  await panel.getByRole('button', { name: 'Zamknij' }).click();

  // Ostrzeżenie RODO przy zapisie pliku wymienia inwestora i adres.
  await klikNaglowka(page, 'Zapisz plik');
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('inwestor');
  await expect(okno).toContainText('adres');
  await okno.getByRole('button', { name: 'Anuluj' }).click();

  const karta = page.getByTestId('karta-projektu');
  // Jedno „Cofnij” cofa jedno pole (ostatnie: adres), reszta zostaje.
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(karta.getByLabel('Adres inwestycji', { exact: true })).toHaveValue('');
  await expect(karta.getByLabel('Inwestor', { exact: true })).toHaveValue('Jan Kowalski');
  await expect(karta.getByLabel('Nazwa projektu', { exact: true })).toHaveValue('Dom Łukasza');
  // Przeładowanie: dane są (po zapisie autozapisu).
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(page).toHaveTitle('Dom Łukasza — Planer Działki');
  await otworzKarte(page);
  await expect(karta.getByLabel('Nazwa projektu', { exact: true })).toHaveValue('Dom Łukasza');
  await expect(karta.getByLabel('Inwestor', { exact: true })).toHaveValue('Jan Kowalski');
});

test('karta „Projekt”: usunięcie nazwy przywraca nazwy plików i tytuł jak bez karty', async ({
  page,
}) => {
  await start(page);
  await otworzKarte(page);
  await wpisz(page, 'Nazwa projektu', 'Dom');
  await expect(page).toHaveTitle('Dom — Planer Działki');
  await wpisz(page, 'Nazwa projektu', '');
  await expect(page).toHaveTitle('Planer Działki');
  await klikNaglowka(page, 'Eksport PDF');
  const panel = page.getByTestId('panel-eksportu-pdf');
  const pobranie = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Pobierz PDF' }).click();
  expect((await pobranie).suggestedFilename()).toBe('dzialka-projekt-1-200.pdf');
});
