import { readFileSync, statSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { tekstDlugiejHistorii } from '../wzorcowe/generujDlugaHistorie';
import { klikNaglowka, przyciskNaglowka } from './naglowek';

/*
 * E23-06a — „Wyczyść historię zmian” i „Zapisz plik” bez historii (ADR-050 p. 4). Wzorzec
 * `dluga-historia`: 3 000 wpisów, > 2 MB tekstu. Czyszczenie to podmiana projektu po migawce
 * (nie operacja): bieżący stan bez zmian, Cofnij nieaktywne, migawka przywraca historię.
 */

const wzorzec = () => ({
  name: 'dluga-historia.planer.json',
  mimeType: 'application/json',
  buffer: Buffer.from(tekstDlugiejHistorii()),
});
const poleX = (page: Page) => page.getByTestId('panel-obiektu').getByLabel('Położenie x');
const historia = (page: Page) => page.getByRole('region', { name: 'Historia wersji' });

async function otworzDluga(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles(wzorzec());
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function wyczysc(page: Page) {
  await historia(page).getByRole('button', { name: 'Wyczyść historię zmian' }).click();
  await page
    .getByTestId('potwierdzenie')
    .getByRole('button', { name: 'Wyczyść historię', exact: true })
    .click();
}

test('dluga-historia: propozycja, czyszczenie, migawka i przywrócenie 3 000 wpisów', async ({
  page,
}) => {
  await otworzDluga(page);
  await klikNaglowka(page, 'Historia wersji');
  await expect(historia(page).getByTestId('historia-rozmiar')).toContainText('3000 wpisów');
  await expect(historia(page).getByTestId('historia-propozycja')).toBeVisible();
  await expect(historia(page)).toContainText('nie przyciskiem Cofnij');

  await wyczysc(page);
  await expect(page.locator('main').getByRole('status')).toContainText(
    'Wpisów przed wyczyszczeniem: 3000',
  );
  await expect(historia(page).getByTestId('historia-rozmiar')).toContainText('0 wpisów');
  await expect(historia(page).getByTestId('historia-propozycja')).toHaveCount(0);
  const migawka = historia(page)
    .getByRole('listitem')
    .filter({ hasText: 'Przed wyczyszczeniem historii zmian' });
  await expect(migawka).toHaveCount(1);

  await migawka.getByRole('button', { name: 'Przywróć' }).click();
  await klikNaglowka(page, 'Historia wersji');
  await expect(historia(page).getByTestId('historia-rozmiar')).toContainText('3000 wpisów');
});

test('czyszczenie: bieżący stan bez zmian, Cofnij nieaktywne', async ({ page }) => {
  await page.goto('/');
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await poleX(page).click();
  await poleX(page).fill('4,00');
  await poleX(page).press('Enter');
  await expect(poleX(page)).toHaveValue('4,00 m');
  await expect(page.getByRole('button', { name: 'Cofnij' })).toBeEnabled();

  await klikNaglowka(page, 'Historia wersji');
  await wyczysc(page);
  await expect(page.locator('main').getByRole('status')).toContainText('Wyczyszczono historię');
  await expect(page.getByRole('button', { name: 'Cofnij' })).toBeDisabled();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(poleX(page)).toHaveValue('4,00 m');
});

test('„Zapisz plik”: domyślnie z historią (bajt w bajt), z opcją — bez historii', async ({
  page,
}) => {
  await otworzDluga(page);
  const wzor = JSON.parse(tekstDlugiejHistorii());
  const pobranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  // Plik z danymi osobowymi nie występuje we wzorcu — pobranie od razu.
  const plik = await pobranie;
  const tekst = readFileSync((await plik.path()) ?? '', 'utf8');
  // Układ pliku jak dotąd: wcięcie 2 spacje, końcowy znak nowej linii; treść = wzorzec (z historią).
  expect(tekst.endsWith('}\n')).toBe(true);
  expect(tekst.startsWith('{\n  "schemaVersion"')).toBe(true);
  expect(JSON.parse(tekst)).toEqual(wzor);
  expect(tekst.length).toBeGreaterThan(2_000_000);

  await klikNaglowka(page, 'Historia wersji');
  await historia(page).getByLabel('Zapisuj plik bez historii zmian').check();
  const bez = page.waitForEvent('download');
  await (await przyciskNaglowka(page, 'Zapisz plik')).click();
  const pobrany = await bez;
  const sciezka = (await pobrany.path()) ?? '';
  const tekstBez = readFileSync(sciezka, 'utf8');
  expect(tekstBez.startsWith('{\n  "schemaVersion"')).toBe(true);
  expect(JSON.parse(tekstBez)).toEqual({ ...wzor, history: [] });
  expect(statSync(sciezka).size).toBeLessThan(20_000);
});
