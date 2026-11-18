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

/*
 * Kosztorys z ceną własną i panel cen z notowaniem (WCAG 2.5.3 `label-content-name-mismatch`: „Wróć do
 * cennika”, „Użyte w kosztorysie”). Wzorzec `ceny-dom` z cennikiem FIKCYJNYM (`__PLANER_KOSZTORYS__`,
 * tylko w trybie e2e) — jak `ceny-sklepy.spec.ts`.
 */
const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const ZALOZENIA_CEN = {
  id: 'zalozenia-testowe',
  wersja: '0.1.0',
  zweryfikowane: false,
  uwaga: 'Założenia testowe.',
  lawaSzerokoscMm: 500,
  lawaWysokoscMm: 300,
  scianaFundamentowaGruboscMm: 250,
  scianaFundamentowaWysokoscMm: 600,
  gruboscScianBudynkowMm: 250,
};

for (const motyw of MOTYWY) {
  test(`axe, motyw ${motyw}: kosztorys z ceną własną i panel cen z notowaniem`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: motyw, reducedMotion: 'reduce' });
    await page.addInitScript(
      (d) => {
        (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
      },
      {
        cennik: JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json')) as unknown,
        zalozenia: ZALOZENIA_CEN,
        warianty: JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json')) as unknown,
      },
    );
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: 'ceny-dom.planer.json',
      mimeType: 'application/json',
      buffer: Buffer.from(wzor('ceny-dom.planer.json')),
    });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');

    const kosztorys = page.getByTestId('kosztorys');
    await expect(kosztorys.getByTestId('suma-brutto')).toBeVisible();
    const etapy = kosztorys.getByRole('list', { name: 'Etapy kosztorysu' }).locator('> li');
    for (let i = 0; i < (await etapy.count()); i++) {
      const przycisk = etapy.nth(i).getByRole('button').first();
      if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
    }
    const wiersz = kosztorys
      .locator('[data-testid="wiersz-kosztorysu"][data-klucz$="|okna-material"]')
      .first();
    await wiersz.scrollIntoViewIfNeeded();
    await wiersz.getByRole('button', { name: /^Ceny w sklepach \(\d+\)/ }).click();
    const sklepA = wiersz.locator('[data-testid="notowanie-aktualne"][data-sklep="sklep-a"]');
    await expect(sklepA).toBeVisible();
    // Przed użyciem: „Użyj w kosztorysie” (nazwa zaczyna się od widocznego tekstu).
    await expect(sklepA.getByRole('button', { name: /^Użyj w kosztorysie: / })).toBeVisible();
    await sprawdz(page, 'panel cen z notowaniem');

    await sklepA.getByRole('button', { name: /^Użyj w kosztorysie: / }).click();
    // Cena własna (z notowania): „Wróć do cennika” i „Użyte w kosztorysie”.
    await expect(wiersz.getByRole('button', { name: /^Wróć do cennika: / })).toBeVisible();
    await expect(sklepA.getByRole('button', { name: /^Użyte w kosztorysie: / })).toBeDisabled();
    await sprawdz(page, 'kosztorys z ceną własną');
  });
}
