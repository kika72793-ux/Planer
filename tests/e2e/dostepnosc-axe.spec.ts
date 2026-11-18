import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';
import { otworzAsystenta } from './asystentPomocnicze';

/*
 * E23-04a — axe (WCAG 2.x A/AA) na kluczowych ekranach, motyw jasny i ciemny (system), desktop + telefon.
 * Wymaganie: zero naruszeń `serious` i `critical`. Żadnych wyłączonych reguł: `canvas` sceny 3D nie ma
 * reguły, która by go dotyczyła (axe nie analizuje zawartości płótna), a sterowanie 3D jest zwykłymi
 * przyciskami HTML — dlatego lista wyjątków jest pusta.
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/wszystkie-obiekty.planer.json', import.meta.url),
  'utf8',
);
const MOTYWY = ['light', 'dark'] as const;

async function wczytajWzorzec(page: Page) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wszystkie-obiekty.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function sprawdz(page: Page, ekran: string) {
  const wynik = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const ciezkie = wynik.violations
    .filter((n) => n.impact === 'serious' || n.impact === 'critical')
    .map((n) => ({
      regula: n.id,
      wplyw: n.impact,
      elementy: n.nodes
        .slice(0, 4)
        .map((e) => `${e.target.join(' ')} :: ${e.failureSummary ?? ''}`),
    }));
  expect(ciezkie, `${ekran}: naruszenia axe`).toEqual([]);
}

for (const motyw of MOTYWY) {
  test.describe(`axe, motyw ${motyw}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: motyw, reducedMotion: 'reduce' });
      await page.goto('/');
      await expect(page.getByTestId('dzialka')).toBeVisible();
    });

    test('start i panel działki', async ({ page }) => {
      await sprawdz(page, 'start');
      await expect(page.getByRole('region', { name: 'Działka' })).toBeVisible();
      await sprawdz(page, 'panel działki');
    });

    test('zaznaczony obiekt i streszczenie rzutu', async ({ page }) => {
      await wczytajWzorzec(page);
      const dom = page.locator('[data-testid="obiekt"] [data-testid="obrys-obiektu"]').first();
      await dom.click({ force: true });
      await expect(page.getByTestId('panel-obiektu')).toBeVisible();
      await expect(page.getByTestId('streszczenie-rzutu')).toContainText('Zaznaczony:');
      await sprawdz(page, 'obiekt zaznaczony');
    });

    test('kosztorys i plan budowy', async ({ page }) => {
      await expect(page.getByTestId('plan-budowy')).toBeVisible();
      await sprawdz(page, 'plan budowy');
      await expect(page.getByTestId('kosztorys')).toBeVisible();
      await sprawdz(page, 'kosztorys');
    });

    test('asystent', async ({ page }) => {
      await otworzAsystenta(page);
      await sprawdz(page, 'asystent');
    });

    test('widok 3D', async ({ page }) => {
      await page.getByRole('button', { name: '3D', exact: true }).click();
      await expect(page.getByTestId('scena-3d')).toBeVisible();
      await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });
      await sprawdz(page, 'widok 3D');
    });

    test('okna nagłówka: Eksport PDF, Historia wersji, Poradniki, Skróty', async ({ page }) => {
      await klikNaglowka(page, 'Eksport PDF');
      await expect(page.getByRole('region', { name: 'Eksport PDF' })).toBeVisible();
      await sprawdz(page, 'Eksport PDF');
      await page.keyboard.press('Escape');

      await klikNaglowka(page, /Historia/);
      await expect(page.getByRole('region', { name: 'Historia wersji' })).toBeVisible();
      await sprawdz(page, 'Historia wersji');
      await page.keyboard.press('Escape');

      await klikNaglowka(page, /Poradniki/);
      await expect(page.getByRole('dialog', { name: 'Poradniki i słownik' })).toBeVisible();
      await sprawdz(page, 'Poradniki');
      await page.keyboard.press('Escape');

      await klikNaglowka(page, 'Skróty');
      await expect(page.getByRole('region', { name: 'Skróty klawiaturowe' })).toBeVisible();
      await sprawdz(page, 'Skróty');
    });
  });
}
