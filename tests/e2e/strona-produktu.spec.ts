import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const STRONY = [
  ['/o-planerze/', /Planer Działki/],
  ['/prywatnosc/', /Polityka prywatności/],
  ['/regulamin/', /Regulamin/],
] as const;

for (const [sciezka, tytul] of STRONY) {
  test(`strona ${sciezka} ma tytuł, opis, język i link do aplikacji`, async ({ page }) => {
    await page.goto(sciezka);
    await expect(page).toHaveTitle(tytul);
    await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.{40,}/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/$/);
    await expect(page.locator('meta[property="og:title"]')).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Aplikacja' })).toHaveAttribute('href', '/');
  });
}

test('szablon regulaminu ma ostrzeżenie dla prawnika', async ({ page }) => {
  await page.goto('/regulamin/');
  await expect(page.getByRole('note')).toContainText('wymaga weryfikacji przez prawnika');
});

test('polityka prywatności: plakietka szkicu i opis przetwarzania (E23-10a)', async ({ page }) => {
  await page.goto('/prywatnosc/');
  await expect(page.getByRole('note')).toContainText('Szkic — do weryfikacji przez prawnika');
  for (const naglowek of ['Konta', 'Dane zapisywane na Twoim urządzeniu', 'Jak usunąć dane']) {
    await expect(page.getByRole('heading', { name: naglowek, exact: true })).toBeVisible();
  }
  await expect(page.locator('main')).toContainText('Analityka bez śledzenia');
});

test('„O Planerze” pokazuje wersję z package.json (E23-10a)', async ({ page }) => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  await page.goto('/o-planerze/');
  await expect(page.getByTestId('wersja')).toHaveText(pkg.version);
});

test('stopka aplikacji ma linki do stron produktu', async ({ page, isMobile }) => {
  await page.goto('/');
  const stopka = page.getByRole('navigation', { name: 'Informacje' });
  await expect(stopka.getByRole('link', { name: 'O Planerze' })).toHaveAttribute(
    'href',
    '/o-planerze/',
  );
  if (!isMobile) {
    await expect(stopka.getByRole('link', { name: 'Prywatność' })).toHaveAttribute(
      'href',
      '/prywatnosc/',
    );
    await expect(stopka.getByRole('link', { name: 'Regulamin' })).toHaveAttribute(
      'href',
      '/regulamin/',
    );
    return;
  }
  // Na telefonie stopka ma tylko „O Planerze” (jeden wiersz); prywatność i regulamin są
  // osiągalne stamtąd.
  await stopka.getByRole('link', { name: 'O Planerze' }).click();
  await expect(page.getByRole('link', { name: 'Polityka prywatności' })).toHaveAttribute(
    'href',
    '/prywatnosc/',
  );
  await expect(page.getByRole('link', { name: 'Regulamin' })).toHaveAttribute(
    'href',
    '/regulamin/',
  );
});

test('robots.txt i sitemap.xml istnieją', async ({ request }) => {
  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap:');
  const mapa = await (await request.get('/sitemap.xml')).text();
  for (const s of ['/o-planerze/', '/prywatnosc/', '/regulamin/']) expect(mapa).toContain(s);
});
