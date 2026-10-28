import { expect, test, type CDPSession, type Page } from '@playwright/test';

/** Gesty dotykowe przez CDP (zdarzenia pointer z pointerType „touch”). */
async function dotyk(
  cdp: CDPSession,
  typ: 'touchStart' | 'touchMove' | 'touchEnd',
  punkty: { x: number; y: number }[],
) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: typ,
    touchPoints: punkty.map((p, i) => ({ ...p, id: i + 1 })),
  });
}

async function srodekDomu(page: Page) {
  const box = await page
    .locator('[data-testid="obiekt"][data-id="dom-1"] [data-testid="obrys-obiektu"]')
    .boundingBox();
  if (!box) throw new Error('brak domu');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Liczba zmian w historii z panelu (rozwija go, gdy jest zwinięty). */
async function zmianWHistorii(page: Page, n: number) {
  const rozwin = page.getByRole('button', { name: 'Rozwiń panel' });
  if (await rozwin.isVisible()) await rozwin.click();
  await expect(page.getByText(`zmian w historii: ${n}`)).toBeVisible();
}

test.beforeEach(async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== 'chromium', 'gest dotykowy przez CDP (Chromium, telefon)');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('palec na niezaznaczonym domu przesuwa widok, nie dom', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const s = await srodekDomu(page);
  await dotyk(cdp, 'touchStart', [s]);
  for (let i = 1; i <= 6; i++) await dotyk(cdp, 'touchMove', [{ x: s.x + i * 8, y: s.y }]);
  await dotyk(cdp, 'touchEnd', []);
  await zmianWHistorii(page, 0);
  const po = await srodekDomu(page);
  expect(po.x - s.x).toBeCloseTo(48, 0);
});

test('zaznaczony dom: jedno przeciągnięcie palcem = jedna operacja; drugi palec anuluje', async ({
  page,
}) => {
  const cdp = await page.context().newCDPSession(page);
  await page.getByRole('button', { name: 'dom „dom-1”' }).click();
  await page.getByRole('button', { name: 'Zwiń panel' }).click();
  // Po zwinięciu panelu rzut jest większy — położenie domu liczymy dopiero teraz.
  const s = await srodekDomu(page);
  await dotyk(cdp, 'touchStart', [s]);
  for (let i = 1; i <= 8; i++) await dotyk(cdp, 'touchMove', [{ x: s.x + i * 6, y: s.y }]);
  await dotyk(cdp, 'touchEnd', []);
  await zmianWHistorii(page, 1);
  await page.getByRole('button', { name: 'Zwiń panel' }).click();

  // Drugi palec w trakcie przeciągania: przybliżanie, bez operacji na obiekcie.
  const t = await srodekDomu(page);
  await dotyk(cdp, 'touchStart', [t]);
  await dotyk(cdp, 'touchMove', [{ x: t.x + 20, y: t.y }]);
  await dotyk(cdp, 'touchStart', [
    { x: t.x + 20, y: t.y },
    { x: t.x + 60, y: t.y + 40 },
  ]);
  await dotyk(cdp, 'touchMove', [
    { x: t.x + 10, y: t.y },
    { x: t.x + 80, y: t.y + 60 },
  ]);
  await dotyk(cdp, 'touchEnd', []);
  await zmianWHistorii(page, 1);
});
