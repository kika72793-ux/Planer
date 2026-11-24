import { expect, test, type Page } from '@playwright/test';

/**
 * E23-09b: wyrażenia w polach liczbowych („22+3”), menu pod prawym przyciskiem myszy i strzałki
 * przesuwające zaznaczony obiekt (10 mm, Shift 100 mm, Alt 1 mm; kilka naciśnięć = jedna operacja).
 */

const panel = (page: Page) => page.getByTestId('panel-obiektu');
const pole = (page: Page, nazwa: string) => panel(page).getByLabel(nazwa, { exact: true });
const liczbaZmian = (page: Page) => page.getByText(/zmian w historii: \d+/);

async function wpisz(page: Page, nazwa: string, tekst: string) {
  await pole(page, nazwa).click();
  await pole(page, nazwa).fill(tekst);
  await pole(page, nazwa).press('Enter');
}

/** Klik w dom i czekanie, aż doczyta się obsługa klawiatury obiektu (leniwy kawałek, poza startem). */
async function zaznaczDomWRzucie(page: Page) {
  const s = await srodekDomu(page);
  await page.mouse.click(s.x, s.y);
  await expect(page.getByTestId('komunikat-strzalek')).toBeAttached();
  await page.getByTestId('rzut').focus();
}

async function srodekDomu(page: Page) {
  const box = await page
    .locator('[data-testid="obiekt"][data-id="dom-1"] [data-testid="obrys-obiektu"]')
    .boundingBox();
  if (!box) throw new Error('brak domu');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test.describe('wyrażenia w polach (komputer i telefon)', () => {
  test.beforeEach(async ({ page }) => {
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    await expect(pole(page, 'Położenie x')).toHaveValue('5,40 m');
  });

  test('„22+3” w szerokości → 25,00 m i jedno „Cofnij”', async ({ page }) => {
    const przed = await pole(page, 'Szerokość').inputValue();
    await wpisz(page, 'Szerokość', '22+3');
    await expect(pole(page, 'Szerokość')).toHaveValue('25,00 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);
    await page.getByRole('button', { name: 'Cofnij' }).click();
    await expect(pole(page, 'Szerokość')).toHaveValue(przed);
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 0$/);
  });

  test('jednostki i nawiasy: „2 m + 30 cm”, „(4+2)/3”, „9,00+0,25”', async ({ page }) => {
    await wpisz(page, 'Położenie x', '2 m + 30 cm');
    await expect(pole(page, 'Położenie x')).toHaveValue('2,30 m');
    await wpisz(page, 'Położenie x', '(4+2)/3');
    await expect(pole(page, 'Położenie x')).toHaveValue('2,00 m');
    await wpisz(page, 'Położenie x', '9,00+0,25');
    await expect(pole(page, 'Położenie x')).toHaveValue('9,25 m');
  });

  test('błędne wyrażenie: komunikat z przykładem, projekt bez zmian', async ({ page }) => {
    await wpisz(page, 'Położenie x', '1/0');
    await expect(page.getByRole('alert')).toContainText('Dzielenie przez zero');
    await wpisz(page, 'Położenie x', 'alert(1)');
    await expect(page.getByRole('alert')).toContainText('22+3');
    await pole(page, 'Położenie x').press('Escape');
    await expect(pole(page, 'Położenie x')).toHaveValue('5,40 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 0$/);
  });

  test('pole kąta liczy wyrażenia: „45+45” → 90°', async ({ page }) => {
    await wpisz(page, 'Obrót', '45+45');
    await expect(pole(page, 'Obrót')).toHaveValue('90°');
  });
});

test.describe('menu pod prawym przyciskiem i strzałki (komputer)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'mysz i klawiatura fizyczna tylko na komputerze');
  });

  test('prawy przycisk na domu: menu z pozycjami jak po przytrzymaniu, Esc zamyka', async ({
    page,
  }) => {
    const s = await srodekDomu(page);
    await page.mouse.click(s.x, s.y, { button: 'right' });
    const menu = page.getByRole('menu', { name: 'Menu obiektu' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveText(['Powiel', 'Usuń', 'Obróć']);
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 0$/);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 0$/);
  });

  test('prawy przycisk poza obiektami nie otwiera menu', async ({ page }) => {
    const rzut = await page.getByTestId('rzut').boundingBox();
    if (!rzut) throw new Error('brak rzutu');
    await page.mouse.click(rzut.x + 6, rzut.y + 6, { button: 'right' });
    await expect(page.getByRole('menu', { name: 'Menu obiektu' })).toBeHidden();
  });

  test('Shift+F10 na zaznaczonym domu otwiera menu, „Powiel” = jedna operacja', async ({
    page,
  }) => {
    await zaznaczDomWRzucie(page);
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu', { name: 'Menu obiektu' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Powiel' }).click();
    await expect(menu).toBeHidden();
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);
  });

  test('trzy naciśnięcia strzałki → jeden wpis historii, +30 mm; Cofnij wraca', async ({
    page,
  }) => {
    await zaznaczDomWRzucie(page);
    await expect(pole(page, 'Położenie x')).toHaveValue('5,40 m');
    const skalaPrzed = await page.getByTestId('rzut').getAttribute('data-skala');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    // Podgląd na żywo i komunikat dla czytnika ekranu z odległością od granicy.
    await expect(page.getByTestId('komunikat-strzalek')).toContainText(
      'Przesunięto o 30 mm w prawo',
    );
    await expect(page.getByTestId('komunikat-strzalek')).toContainText('do granicy');
    await expect(pole(page, 'Położenie x')).toHaveValue('5,43 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);
    // Strzałki przesuwały obiekt, nie widok.
    expect(await page.getByTestId('rzut').getAttribute('data-skala')).toBe(skalaPrzed);
    await page.getByRole('button', { name: 'Cofnij' }).click();
    await expect(pole(page, 'Położenie x')).toHaveValue('5,40 m');
  });

  test('Ctrl+Z zaraz po strzałkach: zaległe przesunięcie zatwierdzone, cofnięty cały ruch', async ({
    page,
  }) => {
    await zaznaczDomWRzucie(page);
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Control+z');
    await expect(pole(page, 'Położenie x')).toHaveValue('5,40 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 0$/);
    // Odłożone przesunięcie nie wykonuje się po pauzie (historia bez zaległego wpisu).
    await page.waitForTimeout(1000);
    await expect(pole(page, 'Położenie x')).toHaveValue('5,40 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 0$/);
  });

  test('Ctrl+Y po Ctrl+Z ponawia ruch: jeden wpis, +30 mm', async ({ page }) => {
    await zaznaczDomWRzucie(page);
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Control+z');
    await expect(pole(page, 'Położenie x')).toHaveValue('5,40 m');
    await page.keyboard.press('Control+y');
    await expect(pole(page, 'Położenie x')).toHaveValue('5,43 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);
  });

  test('Shift = 100 mm, Alt = 1 mm, w górę i w dół', async ({ page }) => {
    await zaznaczDomWRzucie(page);
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(pole(page, 'Położenie x')).toHaveValue('5,299 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);
    const y = await pole(page, 'Położenie y').inputValue();
    await page.keyboard.press('ArrowUp');
    await expect(pole(page, 'Położenie y')).not.toHaveValue(y);
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 2$/);
  });

  test('bez zaznaczenia strzałki nadal przesuwają widok', async ({ page }) => {
    await page.getByTestId('rzut').focus();
    const przed = await page.getByTestId('dzialka').boundingBox();
    await page.keyboard.press('ArrowLeft');
    await expect
      .poll(async () => (await page.getByTestId('dzialka').boundingBox())?.x)
      .toBeCloseTo((przed?.x ?? 0) + 50, 0);
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 0$/);
  });
});
