import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Pole „Położenie x” domu w panelu obiektu (E2-06). Zaznaczenie znika po odświeżeniu
 * i wczytaniu pliku, więc przed użyciem zaznaczamy dom z listy obiektów.
 */
async function poleX(page: Page) {
  const pole = page.getByTestId('panel-obiektu').getByLabel('Położenie x');
  if (!(await pole.isVisible())) await page.getByRole('button', { name: 'dom „dom-1”' }).click();
  return pole;
}

/** Wartość pola x — z ponawianiem, bo wczytanie projektu w tle zdejmuje zaznaczenie. */
async function oczekujX(page: Page, wartosc: string) {
  await expect(async () => {
    await expect(await poleX(page)).toHaveValue(wartosc, { timeout: 500 });
  }).toPass();
}

async function wpiszX(page: Page, tekst: string) {
  await (await poleX(page)).click();
  await (await poleX(page)).fill(tekst);
  await (await poleX(page)).press('Enter');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await oczekujX(page, '5,40 m');
});

test('wpisanie 4,00 m, cofnij i ponów (przyciski i skróty klawiszowe)', async ({ page }) => {
  await wpiszX(page, '4,00');
  await oczekujX(page, '4,00 m');
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await oczekujX(page, '5,40 m');
  await page.getByRole('button', { name: 'Ponów' }).click();
  await oczekujX(page, '4,00 m');

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await oczekujX(page, '5,40 m');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await oczekujX(page, '4,00 m');
});

test('przesunięcie o 1 cm i jednostki: 400 cm, 4010 mm', async ({ page }) => {
  await wpiszX(page, '400 cm');
  await oczekujX(page, '4,00 m');
  await wpiszX(page, '4010 mm');
  await oczekujX(page, '4,01 m');
});

test('wartość dokładniejsza niż 1 mm jest odrzucana z komunikatem', async ({ page }) => {
  await wpiszX(page, '4,0005');
  await expect(page.getByRole('alert')).toContainText('1 mm');
  await (await poleX(page)).press('Escape');
  await oczekujX(page, '5,40 m');
  await expect(page.getByRole('button', { name: 'Cofnij' })).toBeDisabled();
});

const liczbaZmian = (page: Page) => page.getByText(/zmian w historii: \d+/);

test('wejście w pole i wyjście bez zmian nie zmienia projektu (także wartości co do mm)', async ({
  page,
}) => {
  await wpiszX(page, '4,005');
  await oczekujX(page, '4,005 m');
  await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);
  for (let i = 0; i < 2; i++) {
    await (await poleX(page)).click();
    await page.locator('body').click({ position: { x: 5, y: 5 } });
  }
  await oczekujX(page, '4,005 m');
  await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);
});

test('po zatwierdzeniu Enterem można od razu wpisać poprzednią wartość', async ({ page }) => {
  await wpiszX(page, '4,00');
  await oczekujX(page, '4,00 m');
  await (await poleX(page)).fill('5,40');
  await (await poleX(page)).press('Enter');
  await oczekujX(page, '5,40 m');
  await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 2$/);
});

test('Escape porzuca poprawną wpisaną wartość', async ({ page }) => {
  await (await poleX(page)).click();
  await (await poleX(page)).fill('3,00');
  await (await poleX(page)).press('Escape');
  await oczekujX(page, '5,40 m');
  await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 0$/);
  await expect(page.getByRole('button', { name: 'Cofnij' })).toBeDisabled();
});

test('autozapis: stan wraca po przeładowaniu strony', async ({ page }) => {
  await wpiszX(page, '4,00');
  // Status zmienia się na „Zapisywanie…” synchronicznie z operacją, więc to czeka na zapis.
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
  await page.reload();
  await oczekujX(page, '4,00 m');
});

test('zapis pliku: w JSON jest dokładnie 4000 mm', async ({ page }) => {
  await wpiszX(page, '4,00');
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  const plik = await pobieranie;
  expect(plik.suggestedFilename()).toMatch(/^dzialka-projekt-\d{4}-\d{2}-\d{2}\.planer\.json$/);
  const projekt = JSON.parse(readFileSync((await plik.path()) ?? '', 'utf8'));
  expect(projekt.objects[0].pos).toEqual([4000, 12000]);
  expect(projekt.schemaVersion).toBe(4);
});

test('otwarcie pliku w starym formacie i przywrócenie poprzedniej wersji', async ({ page }) => {
  await wpiszX(page, '3,00');
  await page
    .getByTestId('wybor-pliku')
    .setInputFiles('tests/wzorcowe/stary-format-v0-metry.planer.json');
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await oczekujX(page, '5,40 m');

  await page.getByRole('button', { name: 'Historia wersji' }).click();
  const historia = page.getByRole('region', { name: 'Historia wersji' });
  await expect(historia).toContainText('przed otwarciem pliku');
  await expect(historia).toContainText('sprzed aktualizacji aplikacji');
  await historia
    .getByRole('listitem')
    .filter({ hasText: 'przed otwarciem pliku' })
    .getByRole('button', { name: 'Przywróć' })
    .click();
  await oczekujX(page, '3,00 m');
});

test('uszkodzony plik: komunikat, projekt bez zmian', async ({ page }) => {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'zly.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"schemaVersion": 1, '),
  });
  await expect(page.getByRole('alert')).toContainText('uszkodzony');
  await oczekujX(page, '5,40 m');
});
