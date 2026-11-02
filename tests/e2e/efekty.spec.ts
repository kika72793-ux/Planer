import { expect, test, type Page } from '@playwright/test';

// E9-03a: łańcuch efektów (GTAO, bloom, SMAA/FXAA, AgX) — `?efekty=1` wymusza go także na
// renderze programowym; `?efekty=0` go wyłącza. Sprawdzamy, że moduł się doczytuje, scena
// dalej rysuje klatki i nie ma błędów strony ani błędów konsoli z rysowania.

type Okno = { __scena?: { klatki: unknown[] } };

async function otworz3D(page: Page, adres: string) {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') bledy.push(m.text());
  });
  await page.goto(adres);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => (window as never as Okno).__scena?.klatki.length, null, {
    timeout: 20_000,
  });
  return bledy;
}

const wczytanoLancuch = (page: Page) =>
  page.evaluate(() =>
    performance.getEntriesByType('resource').some((e) => /\/lancuch-[^/]*\.js(\?|$)/.test(e.name)),
  );

test('?efekty=1: moduł łańcucha się doczytuje, scena rysuje kolejne klatki bez błędów', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const bledy = await otworz3D(page, '/?efekty=1');
  await expect.poll(() => wczytanoLancuch(page), { timeout: 30_000 }).toBe(true);
  const przed = await page.evaluate(() => (window as never as Okno).__scena?.klatki.length ?? 0);
  // Ruch kamery (rysowanie na żądanie) wymusza kolejną klatkę przez łańcuch.
  await page.getByRole('button', { name: 'Dopasuj widok' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as never as Okno).__scena?.klatki.length ?? 0), {
      timeout: 30_000,
    })
    .toBeGreaterThan(przed);
  expect(bledy).toEqual([]);
});

test('?efekty=0: łańcuch nie jest doczytywany', async ({ page }) => {
  const bledy = await otworz3D(page, '/?efekty=0');
  expect(await wczytanoLancuch(page)).toBe(false);
  expect(bledy).toEqual([]);
});
