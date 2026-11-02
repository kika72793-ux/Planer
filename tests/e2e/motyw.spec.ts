import { expect, test, type Locator, type Page } from '@playwright/test';

// E9-11a: motyw jasny / ciemny / systemowy — przełącznik w pasku, zapis w localStorage,
// stosowany przed pierwszym malowaniem.

const KLUCZ = 'planer-dzialki-motyw';

const motyw = (page: Page) => page.locator('html');
const przycisk = (page: Page, nazwa: 'Jasny' | 'Ciemny' | 'Systemowy') =>
  page.getByRole('group', { name: 'Motyw' }).getByRole('button', { name: nazwa, exact: true });

/** Jasność względna (0 = czerń, 1 = biel) tła elementu, jak ją liczy przeglądarka. */
async function jasnoscTla(cel: Page | Locator, selektor = 'body'): Promise<number> {
  const element = 'goto' in cel ? cel.locator(selektor) : cel;
  const rgb = await element.evaluate((e) => getComputedStyle(e).backgroundColor);
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  if (!m) throw new Error(`Nieoczekiwany kolor tła: ${rgb}`);
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => Number(v) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test.describe('system jasny', () => {
  test.use({ colorScheme: 'light' });

  test('przełącznik zmienia data-motyw, a wybór przeżywa przeładowanie', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'systemowy');
    await expect(przycisk(page, 'Systemowy')).toHaveAttribute('aria-pressed', 'true');

    await przycisk(page, 'Ciemny').click();
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'ciemny');
    await expect(przycisk(page, 'Ciemny')).toHaveAttribute('aria-pressed', 'true');
    await expect(przycisk(page, 'Systemowy')).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate((k) => localStorage.getItem(k), KLUCZ)).toBe('ciemny');
    // W ciemnym motywie tło strony nie jest białe.
    expect(await jasnoscTla(page)).toBeLessThan(0.1);

    await page.reload();
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'ciemny');
    await expect(przycisk(page, 'Ciemny')).toHaveAttribute('aria-pressed', 'true');
    expect(await jasnoscTla(page)).toBeLessThan(0.1);

    await przycisk(page, 'Jasny').click();
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'jasny');
    expect(await jasnoscTla(page)).toBeGreaterThan(0.9);
    await page.reload();
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'jasny');
  });

  test('przełącznik działa z klawiatury (Enter)', async ({ page, isMobile }) => {
    test.skip(isMobile, 'nawigacja klawiaturą na komputerze');
    await page.goto('/');
    await przycisk(page, 'Ciemny').focus();
    await page.keyboard.press('Enter');
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'ciemny');
    await expect(page.getByRole('group', { name: 'Motyw' })).toBeVisible();
  });

  test('motyw jest ustawiony przed uruchomieniem aplikacji (bez migotania)', async ({ page }) => {
    await page.addInitScript((k) => localStorage.setItem(k, 'ciemny'), KLUCZ);
    // Bez pakietu aplikacji: o wyglądzie decyduje tylko skrypt w index.html i arkusz stylów.
    await page.route('**/assets/index-*.js', (r) => r.abort());
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'ciemny');
    await expect(page.locator('body')).toBeAttached();
    expect(await jasnoscTla(page)).toBeLessThan(0.1);
  });

  test('uszkodzona wartość w pamięci → motyw systemowy', async ({ page }) => {
    await page.addInitScript((k) => localStorage.setItem(k, 'fioletowy'), KLUCZ);
    await page.goto('/');
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'systemowy');
    expect(await jasnoscTla(page)).toBeGreaterThan(0.9);
  });
});

test.describe('system ciemny', () => {
  test.use({ colorScheme: 'dark' });

  test('„Systemowy” idzie za systemem, „Jasny” go przesłania', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'systemowy');
    expect(await jasnoscTla(page)).toBeLessThan(0.1);

    await przycisk(page, 'Jasny').click();
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'jasny');
    expect(await jasnoscTla(page)).toBeGreaterThan(0.9);

    await przycisk(page, 'Systemowy').click();
    await expect(motyw(page)).toHaveAttribute('data-motyw', 'systemowy');
    expect(await jasnoscTla(page)).toBeLessThan(0.1);
  });

  test('w ciemnym motywie panel, pasek i pola nie mają białego tła', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    for (const selektor of ['body', 'header', '[data-testid="panel"]', 'footer']) {
      expect(await jasnoscTla(page, selektor), selektor).toBeLessThan(0.1);
    }
    // Karty i pola panelu (tło powierzchni) też są ciemne.
    const pole = page.getByLabel('Wierzchołek 1: x');
    await expect(pole).toBeVisible();
    expect(await jasnoscTla(pole)).toBeLessThan(0.15);
  });
});
