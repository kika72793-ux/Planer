import { expect, test, type Page } from '@playwright/test';

const przewijaPoziomo = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test.describe('telefon 360 px', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test('bez poziomego przewijania przy rozwiniętym i zwiniętym panelu', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    expect(await przewijaPoziomo(page)).toBe(false);
    const uchwyt = page.getByRole('button', { name: 'Zwiń panel' });
    await expect(uchwyt).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByLabel('Wierzchołek 1: x')).toBeVisible();
    await uchwyt.click();
    await expect(page.getByRole('button', { name: 'Rozwiń panel' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await expect(page.getByLabel('Wierzchołek 1: x')).toBeHidden();
    expect(await przewijaPoziomo(page)).toBe(false);
    // Zwinięty panel oddaje miejsce rzutowi.
    const rzut = await page.getByTestId('rzut').boundingBox();
    expect(rzut?.height ?? 0).toBeGreaterThan(500);
    await page.getByRole('button', { name: 'Rozwiń panel' }).click();
    await expect(page.getByLabel('Wierzchołek 1: x')).toBeVisible();
  });

  // 5. recenzja (D7).
  test('link „Przejdź do panelu” rozwija zwinięty panel', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Zwiń panel' }).click();
    await expect(page.getByLabel('Wierzchołek 1: x')).toBeHidden();
    await page.getByRole('link', { name: 'Przejdź do panelu' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Wierzchołek 1: x')).toBeVisible();
  });

  test('„Historia wersji” rozwija zwinięty panel', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Zwiń panel' }).click();
    await page.getByRole('button', { name: 'Historia wersji' }).click();
    await expect(page.getByRole('region', { name: 'Historia wersji' })).toBeVisible();
  });
});

test('komputer: panel obok rzutu, rzut na całą wysokość', async ({ page, isMobile }) => {
  test.skip(isMobile, 'układ dwukolumnowy tylko na komputerze');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const rzut = await page.getByTestId('rzut').boundingBox();
  const panel = await page.getByTestId('panel').boundingBox();
  if (!rzut || !panel) throw new Error('brak rzutu lub panelu');
  expect(panel.x).toBeGreaterThanOrEqual(rzut.x + rzut.width - 1);
  expect(rzut.height).toBeGreaterThan(600);
  await expect(page.getByRole('button', { name: /panel/ })).toBeHidden();
  expect(await przewijaPoziomo(page)).toBe(false);
});

test('klawiatura: link „Przejdź do panelu” i kolejność pól w panelu', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'nawigacja klawiaturą na komputerze');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.keyboard.press('Tab');
  const link = page.getByRole('link', { name: 'Przejdź do panelu' });
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  // Pierwszy w panelu jest pasek schowka (przyciski bez zaznaczenia są wyłączone — Tab je pomija).
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Zaznacz wiele' })).toBeFocused();
  // Przyciski pomocy paneli (E12-03c) stoją w kolejności czytania: na końcu paska schowka i pod nagłówkiem działki.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Pomoc: Kopiowanie i powielanie' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Narysuj granicę od nowa' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Pomoc: Działka' })).toBeFocused();
  // Sekcja „Znajdź działkę” (E4-03): grupa radio (jeden przystanek), identyfikator, Szukaj.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: 'Pełny identyfikator' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Identyfikator działki')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Szukaj' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Bok od drogi')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Wierzchołek 1: x')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Wierzchołek 1: y')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Kąt w wierzchołku 1')).toBeFocused();
});

test('przełącznik widoku: 2D aktywny na starcie, 3D dostępny (E3-01)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '2D', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: '3D', exact: true })).toBeEnabled();
});

// Pola wierzchołków w panelu (28rem) nie mogą na siebie nachodzić — kolumny zależały od
// szerokości okna, nie panelu (znalezione przy E2-04).
test('panel działki: etykiety pól wierzchołka mieszczą się w swoich kolumnach', async ({
  page,
}) => {
  await page.goto('/');
  const etykiety = page.getByTestId('wierzcholek-1').locator('label');
  await expect(etykiety).toHaveCount(4);
  // Tekst szerszy niż kolumna wystaje na sąsiednie pole (scrollWidth > clientWidth).
  const wystaja = await etykiety.evaluateAll((els) =>
    els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
  );
  expect(wystaja).toEqual([]);
});
