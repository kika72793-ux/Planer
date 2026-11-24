import { expect, test, type Page } from '@playwright/test';
import { dotyk, przeciagnij, sesjaDotyku, srodekElementu, stuknij, type Punkt } from './dotyk';

/*
 * E20-07 — uchwyt panelu (arkusz od dołu) na telefonie i tablecie w pionie. Przycisk „Zwiń/Rozwiń
 * panel” jest uchwytem: przeciągnięcie w górę rozwija, w dół zwija (próg połowy drogi albo szybki
 * ruch), ruch < 8 px to stuknięcie. Logika przeciągania doczytuje się przy pierwszym dotyku, więc
 * każdy test zaczyna od pierwszego dotyku uchwytu (najgorszy przypadek).
 */

const ROZMIARY = [
  { nazwa: 'telefon pion 360x780', width: 360, height: 780 },
  { nazwa: 'tablet pion 712x1138', width: 712, height: 1138 },
] as const;

const uchwyt = (page: Page) => page.getByRole('button', { name: /(Zwiń|Rozwiń) panel/ });

for (const r of ROZMIARY) {
  test.describe(r.nazwa, () => {
    test.beforeEach(async ({ page, browserName }, info) => {
      test.skip(
        browserName !== 'chromium' || info.project.name === 'desktop',
        'dotyk tylko w Chromium',
      );
      await page.setViewportSize({ width: r.width, height: r.height });
      await page.goto('/');
      await expect(page.getByTestId('dzialka')).toBeVisible();
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'true');
    });

    const srodek = async (page: Page): Promise<Punkt> => srodekElementu(uchwyt(page));

    test('uchwyt ma cel ≥ 44 px', async ({ page }) => {
      const box = await uchwyt(page).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    });

    test('przeciągnięcie w dół zwija, w górę rozwija', async ({ page }) => {
      const cdp = await sesjaDotyku(page);
      let p = await srodek(page);
      await przeciagnij(cdp, p, { x: p.x, y: p.y + 160 });
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('panel').locator('#panel-tresc')).toBeHidden();
      p = await srodek(page);
      await przeciagnij(cdp, p, { x: p.x, y: p.y - 160 });
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#panel-tresc')).toBeVisible();
    });

    test('za krótkie wolne przeciągnięcie wraca do stanu wyjściowego', async ({ page }) => {
      const cdp = await sesjaDotyku(page);
      await stuknij(cdp, await srodek(page)); // pierwszy dotyk doczytuje moduł; zwija
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'false');
      const p = await srodek(page);
      await dotyk(cdp, 'touchStart', [p]);
      await dotyk(cdp, 'touchMove', [{ x: p.x, y: p.y - 20 }]);
      await dotyk(cdp, 'touchMove', [{ x: p.x, y: p.y - 30 }]);
      await page.waitForTimeout(700); // wolny ruch: poniżej progu szybkości
      await dotyk(cdp, 'touchEnd', []);
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'false');
    });

    test('żywy podgląd: w trakcie przeciągania panel ma transformację', async ({ page }) => {
      const cdp = await sesjaDotyku(page);
      await stuknij(cdp, await srodek(page));
      await stuknij(cdp, await srodek(page)); // otwarty, moduł załadowany
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'true');
      const p = await srodek(page);
      await dotyk(cdp, 'touchStart', [p]);
      await dotyk(cdp, 'touchMove', [{ x: p.x, y: p.y + 40 }]);
      await dotyk(cdp, 'touchMove', [{ x: p.x, y: p.y + 60 }]);
      await expect(page.getByTestId('panel')).toHaveCSS('transform', /matrix\(1, 0, 0, 1, 0, 60\)/);
      await dotyk(cdp, 'touchCancel', []);
      await expect(page.getByTestId('panel')).toHaveCSS('transform', 'none');
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'true');
    });

    test('krótki ruch < 8 px to stuknięcie: przełącza jak przycisk', async ({ page }) => {
      const cdp = await sesjaDotyku(page);
      const p = await srodek(page);
      await przeciagnij(cdp, p, { x: p.x, y: p.y + 5 }, 2);
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'false');
      const q = await srodek(page);
      await przeciagnij(cdp, q, { x: q.x + 4, y: q.y - 6 }, 2);
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'true');
    });

    test('szybki krótki ruch w dół zwija, w górę rozwija', async ({ page }) => {
      const cdp = await sesjaDotyku(page);
      await stuknij(cdp, await srodek(page));
      await stuknij(cdp, await srodek(page)); // moduł załadowany, panel otwarty
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'true');
      let p = await srodek(page);
      await przeciagnij(cdp, p, { x: p.x, y: p.y + 40 }, 2);
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'false');
      p = await srodek(page);
      await przeciagnij(cdp, p, { x: p.x, y: p.y - 40 }, 2);
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'true');
    });

    test('przycisk działa z klawiatury', async ({ page }) => {
      await uchwyt(page).focus();
      await page.keyboard.press('Enter');
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('Space');
      await expect(uchwyt(page)).toHaveAttribute('aria-expanded', 'true');
    });
  });
}
