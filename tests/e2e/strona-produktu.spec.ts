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

test('szablony prawne mają ostrzeżenie dla prawnika', async ({ page }) => {
  for (const s of ['/prywatnosc/', '/regulamin/']) {
    await page.goto(s);
    await expect(page.getByRole('note')).toContainText('wymaga weryfikacji przez prawnika');
  }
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
