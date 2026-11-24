import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/*
 * E23-04a: rozdzielacz zmienia szerokość przyciskami (2.5.7), streszczenie rzutu zmienia się po zaznaczeniu
 * obiektu (1.1.1), fokus Tab przez panel na telefonie zawsze w widocznym obszarze (2.4.11).
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/wszystkie-obiekty.planer.json', import.meta.url),
  'utf8',
);

test('rozdzielacz: przyciski „Węższy/Szerszy” zmieniają szerokość rzutu', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'układ „2D + 3D” istnieje od 1024 px');
  await page.goto('/');
  await page.getByRole('button', { name: '2D + 3D', exact: true }).click();
  const rzut = page.getByTestId('rzut');
  const separator = page.getByTestId('rozdzielacz');
  await expect(separator).toBeVisible();
  const przed = (await rzut.boundingBox())?.width ?? 0;
  await page.getByRole('button', { name: 'Szerszy widok po lewej' }).click();
  await expect.poll(async () => (await rzut.boundingBox())?.width ?? 0).toBeGreaterThan(przed);
  const po = (await rzut.boundingBox())?.width ?? 0;
  await page.getByRole('button', { name: 'Węższy widok po lewej' }).click();
  await page.getByRole('button', { name: 'Węższy widok po lewej' }).click();
  await expect.poll(async () => (await rzut.boundingBox())?.width ?? 0).toBeLessThan(przed);
  expect(po).toBeGreaterThan(przed);
  const cel = await separator.boundingBox();
  const przycisk = await page.getByRole('button', { name: 'Szerszy widok po lewej' }).boundingBox();
  expect(Math.min(przycisk?.width ?? 0, przycisk?.height ?? 0)).toBeGreaterThanOrEqual(24);
  expect(cel?.width).toBeGreaterThanOrEqual(12);
});

test('streszczenie rzutu zmienia się po zaznaczeniu obiektu', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wszystkie-obiekty.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  const streszczenie = page.getByTestId('streszczenie-rzutu');
  await expect(streszczenie).toContainText('Nic nie jest zaznaczone.');
  await expect(page.getByTestId('rzut')).toHaveAttribute(
    'aria-describedby',
    (await streszczenie.getAttribute('id')) ?? '',
  );
  await page
    .locator('[data-testid="obiekt"] [data-testid="obrys-obiektu"]')
    .first()
    .click({ force: true });
  await expect(streszczenie).toContainText(/Zaznaczony: .*najmniejsza odległość od granicy/);
});

test('telefon: Tab przez panel — element z fokusem w całości w widocznym obszarze', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'tylko telefon');
  await page.goto('/');
  await expect(page.getByTestId('panel')).toBeVisible();
  await page.getByTestId('panel').getByRole('textbox').first().focus();
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    const poza = await page.evaluate(() => {
      const el = document.activeElement;
      const vv = window.visualViewport;
      if (!el || !vv) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return null;
      return r.top < -1 || r.bottom > vv.height + 1 ? `${el.tagName} ${r.top}..${r.bottom}` : null;
    });
    expect(poza, `Tab ${i + 1}`).toBeNull();
  }
});
