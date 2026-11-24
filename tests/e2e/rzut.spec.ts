import { expect, test, type Page } from '@playwright/test';

const rzut = (page: Page) => page.getByTestId('rzut');
const skala = async (page: Page) => Number(await rzut(page).getAttribute('data-skala'));

async function prostokatDzialki(page: Page) {
  const box = await page.getByTestId('dzialka').boundingBox();
  if (!box) throw new Error('brak działki na rzucie');
  return box;
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('rzut pokazuje działkę dopasowaną do widoku, drogę, północ i podziałkę', async ({ page }) => {
  const obszar = await rzut(page).boundingBox();
  const dzialka = await prostokatDzialki(page);
  if (!obszar) throw new Error('brak rzutu');
  // Działka mieści się w rzucie z marginesem 40 px (ramka obejmuje też obrys grubości 2 px).
  expect(dzialka.y).toBeGreaterThanOrEqual(obszar.y + 38);
  expect(dzialka.y + dzialka.height).toBeLessThanOrEqual(obszar.y + obszar.height - 38);
  // Proporcje działki 20,8 × 48,1 m.
  expect(dzialka.height / dzialka.width).toBeCloseTo(48.1 / 20.8, 1);
  // Droga wzdłuż dolnego boku (południe): linia pozioma na dole działki.
  const droga = page.getByTestId('droga');
  await expect(droga).toBeAttached();
  expect(await droga.getAttribute('y1')).toBe(await droga.getAttribute('y2'));
  expect(Number(await droga.getAttribute('y1'))).toBeCloseTo(
    dzialka.y + dzialka.height - obszar.y - 1,
    0,
  );
  await expect(page.getByTestId('polnoc')).toBeVisible();
  await expect(page.getByTestId('podzialka')).toBeVisible();
});

test('przybliżanie przyciskiem do 1 cm na ekranie i dopasowanie z powrotem', async ({ page }) => {
  const poczatkowa = await skala(page);
  const przybliz = page.getByRole('button', { name: 'Przybliż' });
  for (let i = 0; i < 40; i++) await przybliz.click();
  // Największe przybliżenie: 10 px/mm, czyli 1 cm = 100 px; podziałka pokazuje 1 cm.
  await expect.poll(() => skala(page)).toBe(10);
  await expect(page.getByTestId('podzialka')).toHaveAttribute('data-mm', '10');
  await expect(page.getByTestId('podzialka')).toContainText('1 cm');
  await page.getByRole('button', { name: 'Dopasuj widok' }).click();
  await expect.poll(() => skala(page)).toBeCloseTo(poczatkowa, 6);
});

test('kółko myszy przybliża wokół kursora', async ({ page, isMobile }) => {
  test.skip(isMobile, 'kółko myszy tylko na komputerze');
  const przed = await skala(page);
  const dzialka = await prostokatDzialki(page);
  await page.mouse.move(dzialka.x + 10, dzialka.y + 10);
  await page.mouse.wheel(0, -400);
  await expect.poll(() => skala(page)).toBeGreaterThan(przed);
  // Strona się nie przewinęła.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('przeciąganie myszą przesuwa rzut', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mysz tylko na komputerze');
  const przed = await prostokatDzialki(page);
  await page.mouse.move(przed.x + przed.width / 2, przed.y + przed.height / 2);
  await page.mouse.down();
  await page.mouse.move(przed.x + przed.width / 2 + 80, przed.y + przed.height / 2 + 30, {
    steps: 5,
  });
  await page.mouse.up();
  const po = await prostokatDzialki(page);
  expect(po.x - przed.x).toBeCloseTo(80, 0);
  expect(po.y - przed.y).toBeCloseTo(30, 0);
});

test('klawiatura: plus przybliża, strzałka przesuwa, zero dopasowuje', async ({ page }) => {
  const przed = await skala(page);
  await rzut(page).focus();
  await page.keyboard.press('+');
  await expect.poll(() => skala(page)).toBeGreaterThan(przed);
  const x = (await prostokatDzialki(page)).x;
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await prostokatDzialki(page)).x).toBeCloseTo(x + 50, 0);
  await page.keyboard.press('0');
  await expect.poll(() => skala(page)).toBeCloseTo(przed, 6);
});

test('telefon: rozsunięcie dwóch palców przybliża', async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== 'chromium', 'gest dotykowy przez CDP (Chromium, telefon)');
  const przed = await skala(page);
  const box = await rzut(page).boundingBox();
  if (!box) throw new Error('brak rzutu');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const dotyk = (typ: 'touchStart' | 'touchMove' | 'touchEnd', odstep: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type: typ,
      touchPoints:
        typ === 'touchEnd'
          ? []
          : [
              { x: cx - odstep, y: cy, id: 1 },
              { x: cx + odstep, y: cy, id: 2 },
            ],
    });
  await dotyk('touchStart', 20);
  for (let odstep = 25; odstep <= 80; odstep += 5) await dotyk('touchMove', odstep);
  await dotyk('touchEnd', 0);
  await expect.poll(() => skala(page)).toBeGreaterThan(przed * 2);
});
