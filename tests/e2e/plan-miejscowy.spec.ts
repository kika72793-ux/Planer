import { expect, test } from '@playwright/test';

// E4-08: wartości z wypisu MPZP/WZ w panelu działki, tabela wskaźników, cofnij.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('wpisanie MPZP i maks. zabudowy, tabela wskaźników, cofnij', async ({ page }) => {
  const sekcja = page.getByRole('region', { name: 'Plan miejscowy / WZ' });
  const zabudowa = sekcja.getByTestId('wskaznik-zabudowa');
  await zabudowa.scrollIntoViewIfNeeded();
  // Demo: dom 100 m² na 1000,48 m² działki.
  await expect(zabudowa).toContainText('10 %');
  await expect(zabudowa).toContainText('brak danych');

  await sekcja.getByLabel('Rodzaj ustaleń').selectOption('MPZP');
  const pole = sekcja.getByLabel('Maks. powierzchnia zabudowy [%]');
  await pole.fill('5');
  await pole.press('Enter');
  await expect(zabudowa).toContainText('≤ 5 %');
  await expect(zabudowa).toContainText('nie spełnia');

  await pole.fill('30,5');
  await pole.press('Enter');
  await expect(zabudowa).toContainText('≤ 30,5 %');
  await expect(zabudowa.getByRole('cell').last()).toHaveText('spełnia');

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(zabudowa).toContainText('≤ 5 %');
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(pole).toHaveValue('');
  await expect(zabudowa).toContainText('brak danych');
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(sekcja.getByLabel('Rodzaj ustaleń')).toHaveValue('');
});

test('linia zabudowy od boku drogi i błędna wartość', async ({ page }) => {
  const sekcja = page.getByRole('region', { name: 'Plan miejscowy / WZ' });
  await sekcja.getByLabel('Rodzaj ustaleń').selectOption('WZ');
  const linia = sekcja.getByLabel(/^Linia od boku 1–2/);
  await linia.fill('15');
  await linia.press('Enter');
  // Dom demo stoi 12 m od boku 1–2.
  const wiersz = sekcja.getByTestId('wskaznik-linia-zabudowy-dom-1-0');
  await expect(wiersz).toContainText('12,00 m');
  await expect(wiersz).toContainText('nie spełnia');

  const procent = sekcja.getByLabel('Min. powierzchnia biologicznie czynna [%]');
  await procent.fill('abc');
  await procent.press('Enter');
  await expect(sekcja.getByRole('alert')).toContainText('Podaj procent');
});

test('data uchwały z klawiatury to jedna zmiana — jedno cofnij (recenzja E4-08)', async ({
  page,
}) => {
  const sekcja = page.getByRole('region', { name: 'Plan miejscowy / WZ' });
  await sekcja.getByLabel('Rodzaj ustaleń').selectOption('MPZP');
  const data = sekcja.getByLabel('Data uchwały / decyzji');
  await data.scrollIntoViewIfNeeded();
  await data.click();
  // Wpisywanie cyfra po cyfrze — po drodze powstają poprawne daty (0002-…, 0020-…).
  await data.pressSequentially('15032024');
  await data.press('Enter');
  // Kolejność pól daty zależy od ustawień regionalnych przeglądarki — liczy się, że data jest
  // ustawiona i że cofnięcie jej to jeden krok.
  await expect(data).toHaveValue(/^2024-\d{2}-\d{2}$/);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(data).toHaveValue('');
  await expect(sekcja.getByLabel('Rodzaj ustaleń')).toHaveValue('MPZP');
});
