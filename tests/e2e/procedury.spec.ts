import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E4-09 (ADR-033) — kreator procedury i lista kontrolna. Fikcyjny zestaw procedur (warunki
 * zmyślone, nie prawo) podstawiany tylko w trybie e2e przez window.__PLANER_ZESTAW_PROCEDUR__.
 */
const FIKCYJNY: unknown = JSON.parse(
  readFileSync(new URL('../fikstury/reguly/procedury-fikcyjne.json', import.meta.url), 'utf8'),
);

async function otworz(page: Page, zestaw?: unknown) {
  if (zestaw !== undefined) {
    await page.addInitScript((z) => {
      (window as unknown as { __PLANER_ZESTAW_PROCEDUR__: unknown }).__PLANER_ZESTAW_PROCEDUR__ = z;
    }, zestaw);
  }
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

const zaznaczDom = (page: Page) =>
  page.getByRole('region', { name: 'Obiekty' }).getByRole('button', { name: /dom-1/ }).click();

test('procedura obiektu: propozycja z podstawą, wybór, ostrzeżenie i cofnij', async ({ page }) => {
  await otworz(page, FIKCYJNY);
  await zaznaczDom(page);
  const sekcja = page.getByTestId('procedura-obiektu');
  await expect(sekcja.getByTestId('proponowana-procedura')).toContainText('pozwolenie na budowę');
  await expect(sekcja.getByTestId('proponowana-procedura')).toContainText('Dz.U. 2000 poz. 9999');
  await expect(sekcja.getByTestId('wersja-procedur')).toContainText('wersja 9.9.8');
  await expect(sekcja.getByTestId('ostrzezenia-procedury')).toContainText('Nie wybrano');

  const wybor = sekcja.getByLabel('Wybrana procedura');
  await wybor.selectOption('notification');
  await expect(sekcja.getByTestId('ostrzezenia-procedury')).toContainText('łagodniejsza');
  await wybor.selectOption('permit');
  await expect(sekcja.getByTestId('ostrzezenia-procedury')).toHaveCount(0);

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(wybor).toHaveValue('notification');
});

test('pusty zestaw: „nie ustalono”; lista kontrolna z postępem i cofnij', async ({ page }) => {
  await otworz(page);
  await zaznaczDom(page);
  await expect(page.getByTestId('proponowana-procedura')).toContainText('nie ustalono');

  const lista = page.getByTestId('lista-kontrolna');
  await lista.scrollIntoViewIfNeeded();
  const postep = lista.getByTestId('postep-listy');
  await expect(postep).toHaveText(/^0 z \d+$/);
  await expect(lista.getByTestId('bez-procedury')).toContainText('dom-1');
  await lista.getByLabel('Mapa do celów projektowych').check();
  await expect(postep).toHaveText(/^1 z \d+$/);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(postep).toHaveText(/^0 z \d+$/);
  await expect(lista.getByLabel('Mapa do celów projektowych')).not.toBeChecked();
});
