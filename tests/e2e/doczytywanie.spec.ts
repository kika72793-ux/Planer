import { expect, test, type Route } from '@playwright/test';

/*
 * Błąd wczytania doczytywanych fragmentów (ocenaApp, Procedury): komunikat z ponowieniem,
 * aplikacja działa dalej, po odblokowaniu ponowienie wczytuje fragment (ADR-021).
 */
test('zablokowane fragmenty: komunikat błędu, aplikacja działa, ponowienie wczytuje', async ({
  page,
}) => {
  const zablokuj = (r: Route) => r.abort('failed');
  await page.route(/\/assets\/(ocenaApp|Procedury)-[^/]*\.js/, zablokuj);
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page
    .getByRole('region', { name: 'Obiekty' })
    .getByRole('button', { name: /dom-1/ })
    .click();

  const zgodnosc = page.getByRole('alert').filter({ hasText: 'zgodność z przepisami' });
  const procedura = page.getByRole('alert').filter({ hasText: 'procedura' });
  await expect(zgodnosc).toContainText('Nie udało się wczytać: zgodność z przepisami');
  await expect(procedura).toContainText('Nie udało się wczytać: procedura');
  // Aplikacja działa dalej: rzut jest na ekranie, a projekt można zmienić.
  await expect(page.getByTestId('rzut')).toBeVisible();
  await page.getByRole('button', { name: 'Dodaj: garaż' }).click();
  await expect(page.locator('[data-testid="obiekt"][data-id="garaz-1"]')).toHaveCount(1);

  await page.unroute(/\/assets\/(ocenaApp|Procedury)-[^/]*\.js/, zablokuj);
  await zgodnosc.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await procedura.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await page
    .getByRole('alert')
    .filter({ hasText: 'lista kontrolna' })
    .getByRole('button', { name: 'Spróbuj ponownie' })
    .click();
  await expect(page.getByTestId('procedura-obiektu')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('region', { name: /Zgodność z przepisami/ })).toBeVisible();
});
