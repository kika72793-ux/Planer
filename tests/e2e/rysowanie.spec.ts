import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const wpis = (page: Page) => page.getByLabel('Wpis z klawiatury');

async function wpisz(page: Page, ...teksty: string[]) {
  for (const t of teksty) {
    await wpis(page).fill(t);
    await wpis(page).press('Enter');
  }
}

async function granicaZPliku(page: Page): Promise<[number, number][]> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')).site.boundary;
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByRole('button', { name: 'Narysuj granicę od nowa' }).click();
  await expect(page.getByRole('region', { name: 'Rysowanie granicy' })).toBeVisible();
});

test('kryterium E1-07: prostokąt 15,00 × 30,00 m z klawiatury ma dokładne wartości w mm', async ({
  page,
}) => {
  await wpisz(page, '0;0', '15<0', '30<90', '15<180');
  await expect(page.getByTestId('liczba-punktow')).toContainText('Narożniki: 4');
  await expect(page.getByTestId('punkt-rysowania')).toHaveCount(4);
  await wpisz(page, ''); // Enter na pustym polu kończy granicę
  await expect(page.getByRole('region', { name: 'Rysowanie granicy' })).toHaveCount(0);
  await expect(page.getByTestId('pole-dzialki')).toHaveText('pole 450,00 m²');
  await expect(page.getByLabel('Wierzchołek 3: x')).toHaveValue('15,00 m');
  await expect(page.getByLabel('Wierzchołek 3: y')).toHaveValue('30,00 m');
  expect(await granicaZPliku(page)).toEqual([
    [0, 0],
    [15000, 0],
    [15000, 30000],
    [0, 30000],
  ]);
  // 5. recenzja (W4): stary bok drogi nie wskazuje przypadkowego boku nowej granicy.
  await expect(page.getByLabel('Bok od drogi')).toHaveValue('');
  await page.getByLabel('Bok od drogi').selectOption({ label: 'Bok 1–2 (granica południowa)' });
  await expect(page.getByLabel('Bok 1–2 (granica od drogi)')).toBeVisible();
  // 5. recenzja (W3): przed zastąpieniem granicy powstała migawka.
  await page.getByRole('button', { name: 'Historia wersji' }).click();
  await expect(page.getByRole('region', { name: 'Historia wersji' })).toContainText(
    'przed narysowaniem nowej granicy',
  );
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByTestId('pole-dzialki')).toHaveText('pole 1000,48 m²');
});

test('narożniki klikane na rzucie z przyciąganiem do 5 cm', async ({ page }) => {
  const rzut = await page.getByTestId('rzut').boundingBox();
  if (!rzut) throw new Error('brak rzutu');
  const punkty: [number, number][] = [
    [0.3, 0.7],
    [0.7, 0.7],
    [0.5, 0.3],
  ];
  for (const [fx, fy] of punkty) {
    await page.mouse.click(rzut.x + rzut.width * fx, rzut.y + rzut.height * fy);
  }
  await expect(page.getByTestId('liczba-punktow')).toContainText('Narożniki: 3');
  await page.getByRole('button', { name: 'Zakończ granicę' }).click();
  await expect(page.getByTestId(/^wierzcholek-/)).toHaveCount(3);
  const granica = await granicaZPliku(page);
  expect(granica).toHaveLength(3);
  for (const [x, y] of granica) {
    expect(Number.isInteger(x / 50) && Number.isInteger(y / 50), `${x};${y}`).toBe(true);
  }
});

test('przesuwanie widoku w trybie rysowania nie dodaje narożnika', async ({ page, isMobile }) => {
  test.skip(isMobile, 'przeciąganie myszą tylko na komputerze');
  const rzut = await page.getByTestId('rzut').boundingBox();
  if (!rzut) throw new Error('brak rzutu');
  await page.mouse.move(rzut.x + 100, rzut.y + 100);
  await page.mouse.down();
  await page.mouse.move(rzut.x + 200, rzut.y + 150, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId('liczba-punktow')).toContainText('Narożniki: 0');
});

test('granica przecinająca się jest odrzucana z powodem; anulowanie zostawia działkę', async ({
  page,
}) => {
  await wpisz(page, '0;0', '10;10', '10;0', '0;10');
  await page.getByRole('button', { name: 'Zakończ granicę' }).click();
  await expect(page.getByRole('alert')).toContainText('przecina się');
  await page.getByRole('button', { name: 'Cofnij punkt' }).click();
  await expect(page.getByTestId('liczba-punktow')).toContainText('Narożniki: 3');
  await page.getByRole('button', { name: 'Anuluj' }).click();
  await expect(page.getByTestId('pole-dzialki')).toHaveText('pole 1000,48 m²');
});

test('błędny wpis daje komunikat', async ({ page }) => {
  await wpisz(page, '15<90');
  await expect(page.getByRole('alert')).toContainText('pierwszy narożnik');
  await wpisz(page, 'abc');
  await expect(page.getByRole('alert')).toBeVisible();
});

// 5. recenzja (D3, D5).
test('prawy przycisk myszy nie dodaje narożnika', async ({ page, isMobile }) => {
  test.skip(isMobile, 'prawy przycisk tylko na komputerze');
  const rzut = await page.getByTestId('rzut').boundingBox();
  if (!rzut) throw new Error('brak rzutu');
  await page.mouse.click(rzut.x + 100, rzut.y + 100, { button: 'right' });
  await page.mouse.click(rzut.x + 120, rzut.y + 100, { button: 'middle' });
  await expect(page.getByTestId('liczba-punktow')).toContainText('Narożniki: 0');
});

test('Escape czyści wpis, drugi Escape anuluje; Ctrl+Z cofa narożnik, nie projekt', async ({
  page,
}) => {
  await wpisz(page, '0;0', '5<0');
  await expect(page.getByTestId('liczba-punktow')).toContainText('Narożniki: 2');
  await wpis(page).press('ControlOrMeta+z');
  await expect(page.getByTestId('liczba-punktow')).toContainText('Narożniki: 1');
  await wpis(page).fill('abc');
  await wpis(page).press('Escape');
  await expect(wpis(page)).toHaveValue('');
  await expect(page.getByRole('region', { name: 'Rysowanie granicy' })).toBeVisible();
  // Ctrl+Z poza polem tekstowym (fokus na rzucie) też cofa narożnik.
  await page.getByTestId('rzut').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('liczba-punktow')).toContainText('Narożniki: 0');
  await expect(page.getByTestId('pole-dzialki')).toHaveText('pole 1000,48 m²');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Rysowanie granicy' })).toHaveCount(0);
  await expect(page.getByTestId('pole-dzialki')).toHaveText('pole 1000,48 m²');
});
