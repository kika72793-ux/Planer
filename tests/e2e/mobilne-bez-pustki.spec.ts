import { expect, test, type Page } from '@playwright/test';
import { przeciagnij, sesjaDotyku } from './dotyk';

/*
 * E23-20 — strona nie przewija się w białą pustkę. Ukryte napisy `sr-only` (position: absolute)
 * w palecie i `legend` nie mogą wystawać poza przewijany panel: wysokość dokumentu nie przekracza
 * wysokości okna (komputer, telefon pion i poziom, tablet) — na starcie, po rozwinięciu panelu,
 * po otwarciu palety i po zaznaczeniu obiektu. Przeciągnięcie palcem po stopce nie zmienia `scrollY`.
 */

const ROZMIARY = [
  { nazwa: 'komputer 1280x900', width: 1280, height: 900 },
  { nazwa: 'telefon pion 412x839', width: 412, height: 839 },
  { nazwa: 'telefon poziom 863x360', width: 863, height: 360 },
  { nazwa: 'tablet pion 712x1138', width: 712, height: 1138 },
  { nazwa: 'tablet poziom 1138x712', width: 1138, height: 712 },
] as const;

const wysokosci = (page: Page) =>
  page.evaluate(() => ({
    dokument: document.scrollingElement?.scrollHeight ?? 0,
    okno: window.innerHeight,
  }));

async function bezPustki(page: Page, etap: string): Promise<void> {
  const w = await wysokosci(page);
  expect(
    w.dokument,
    `${etap}: scrollHeight ${w.dokument}, innerHeight ${w.okno}`,
  ).toBeLessThanOrEqual(w.okno + 1);
}

for (const r of ROZMIARY) {
  test.describe(r.nazwa, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: r.width, height: r.height });
      await page.goto('/');
      await expect(page.getByTestId('dzialka')).toBeVisible();
    });

    test('dokument nie jest wyższy niż okno w kolejnych stanach', async ({ page }) => {
      await bezPustki(page, 'start');

      const uchwyt = page.getByRole('button', { name: /(Zwiń|Rozwiń) panel/ });
      if (await uchwyt.isVisible()) {
        if ((await uchwyt.getAttribute('aria-expanded')) === 'true') await uchwyt.click();
        await uchwyt.click();
        await expect(uchwyt).toHaveAttribute('aria-expanded', 'true');
      }
      await bezPustki(page, 'panel rozwinięty');

      await expect(page.getByRole('heading', { name: 'Dodaj obiekt' })).toBeAttached();
      await bezPustki(page, 'paleta');

      await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
      await expect(page.getByTestId('panel-obiektu')).toBeVisible();
      await bezPustki(page, 'obiekt zaznaczony');
    });

    test('przeciągnięcie palcem po stopce nie przewija strony', async ({
      page,
      browserName,
    }, info) => {
      test.skip(
        browserName !== 'chromium' || info.project.name === 'desktop',
        'dotyk tylko w Chromium',
      );
      const stopka = page.locator('footer').first();
      await expect(stopka).toBeVisible();
      const b = await stopka.boundingBox();
      if (!b) throw new Error('brak stopki');
      const x = b.x + b.width / 2;
      const y = b.y + b.height / 2;
      const cdp = await sesjaDotyku(page);
      await przeciagnij(cdp, { x, y }, { x, y: Math.max(5, y - 200) });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });
  });
}
