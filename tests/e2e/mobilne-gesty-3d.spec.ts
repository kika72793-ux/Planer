import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  dotyk,
  przeciagnij,
  przesunDwomaPalcami,
  sesjaDotyku,
  srodekElementu,
  stuknij,
  szczypnij,
  type Punkt,
} from './dotyk';

/*
 * E20-01d (ADR-048) — gesty dotykowe w scenie 3D (profile `telefon` i `tablet`, CDP): szczypanie
 * zmienia odległość kamery od celu, przesuw dwoma palcami przesuwa cel, stuknięcie zaznacza dom,
 * obrót jednym palcem (≥ 8 px) nie zaznacza, joystick i palec patrzący w spacerze działają razem.
 * Odczyt kamery i zaznaczenia jak w `zaznaczanie-3d.spec.ts` (`__scena`). Gesty nie dotykają historii.
 */

const DOM = 'dom-1';

interface Klatka {
  zaznaczone: string[];
}
type Trojka = [number, number, number];
interface Kamera {
  pozycja: Trojka;
  cel: Trojka;
}
type Scena = {
  klatki: Klatka[];
  kamera: Kamera;
  punktEkranu(id: string): [number, number] | null;
};

const kamera = (page: Page) =>
  page.evaluate(() => (window as never as { __scena: Scena }).__scena.kamera);
/** Odległość euklidesowa dwóch punktów. */
const dystans = (a: Trojka, b: Trojka) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const odleglosc = (k: Kamera) => dystans(k.pozycja, k.cel);
const zaznaczone = (page: Page) =>
  page.evaluate(() => {
    const k = (window as never as { __scena: Scena }).__scena.klatki;
    return (k[k.length - 1] as Klatka).zaznaczone;
  });

async function stabilnaKamera(page: Page) {
  let poprzednia = '';
  let stale = 0;
  for (let i = 0; i < 120; i++) {
    await page.waitForTimeout(150);
    const k = await kamera(page);
    // Po obrocie tłumienie dogasa powoli (render programowy): bezruch z dokładnością 5 cm w trzech
    // kolejnych odczytach (pod obciążeniem klatki są rzadkie, jeden odczyt bywa przed następną).
    const teraz = JSON.stringify([...k.pozycja, ...k.cel].map((v) => Math.round(v * 20)));
    stale = teraz === poprzednia ? stale + 1 : 0;
    if (stale >= 3) return;
    poprzednia = teraz;
  }
  throw new Error('kamera się nie ustabilizowała');
}

async function srodekSceny(page: Page): Promise<Punkt> {
  return srodekElementu(page.getByTestId('scena-3d'));
}

async function punktDomu(page: Page): Promise<Punkt> {
  const p = await page.evaluate(
    (id) => (window as never as { __scena: Scena }).__scena.punktEkranu(id),
    DOM,
  );
  expect(p, 'punkt ekranu domu').not.toBeNull();
  return { x: (p as [number, number])[0], y: (p as [number, number])[1] + 12 };
}

async function zmianWHistorii(page: Page, n: number) {
  await page.getByRole('button', { name: '2D', exact: true }).click();
  const rozwin = page.getByRole('button', { name: 'Rozwiń panel' });
  if (await rozwin.isVisible()) await rozwin.click();
  await expect(page.getByText(`zmian w historii: ${n}`)).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
}

test.beforeEach(async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== 'chromium', 'gest dotykowy przez CDP (Chromium)');
  const plik = readFileSync(
    new URL('../wzorcowe/dom-garaz-i-budynek-gospodarczy.planer.json', import.meta.url),
    'utf8',
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'gesty-3d.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(plik),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as never as { __scena?: Scena }).__scena?.klatki.length);
  await stabilnaKamera(page);
});

test.describe('gesty w scenie 3D', () => {
  test('szczypnięcie: rozsunięcie zmniejsza odległość kamery od celu, zsunięcie zwiększa', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const cdp = await sesjaDotyku(page);
    const srodek = await srodekSceny(page);
    const start = odleglosc(await kamera(page));
    await szczypnij(cdp, srodek, 2);
    await expect.poll(async () => odleglosc(await kamera(page))).toBeLessThan(start * 0.9);
    await stabilnaKamera(page);
    const po = odleglosc(await kamera(page));
    await szczypnij(cdp, srodek, 0.5);
    await expect.poll(async () => odleglosc(await kamera(page))).toBeGreaterThan(po * 1.1);
    await zmianWHistorii(page, 0);
  });

  test('przesuw dwoma palcami przesuwa cel kamery i niczego nie zaznacza', async ({ page }) => {
    test.setTimeout(90_000);
    const cdp = await sesjaDotyku(page);
    const srodek = await srodekSceny(page);
    const przed = (await kamera(page)).cel;
    await przesunDwomaPalcami(cdp, srodek, { x: 60, y: 0 });
    await expect.poll(async () => dystans((await kamera(page)).cel, przed)).toBeGreaterThan(0.5);
    expect(await zaznaczone(page)).toEqual([]);
    await zmianWHistorii(page, 0);
  });

  test('stuknięcie w dom zaznacza go, obrót jednym palcem o 100 px nie', async ({ page }) => {
    test.setTimeout(90_000);
    const cdp = await sesjaDotyku(page);
    const dom = await punktDomu(page);
    const przed = await kamera(page);
    await przeciagnij(cdp, dom, { x: dom.x + 100, y: dom.y });
    await page.waitForTimeout(400);
    expect(await zaznaczone(page)).toEqual([]);
    await expect(page.getByTestId('panel-obiektu')).toHaveCount(0);
    expect(await kamera(page)).not.toEqual(przed);
    await stabilnaKamera(page);
    await stuknij(cdp, await punktDomu(page));
    await expect(page.getByTestId('panel-obiektu')).toContainText(`„${DOM}”`);
    await expect.poll(() => zaznaczone(page)).toEqual([DOM]);
    await zmianWHistorii(page, 0);
  });

  test('dwa palce nigdy nie zaznaczają, nawet bez ruchu na domu', async ({ page }) => {
    const cdp = await sesjaDotyku(page);
    const dom = await punktDomu(page);
    await dotyk(cdp, 'touchStart', [dom]);
    await dotyk(cdp, 'touchStart', [dom, { x: dom.x + 40, y: dom.y }]);
    await dotyk(cdp, 'touchEnd', [{ x: dom.x + 40, y: dom.y }]);
    await dotyk(cdp, 'touchEnd', []);
    await page.waitForTimeout(400);
    expect(await zaznaczone(page)).toEqual([]);
  });

  test('spacer: joystick i drugi palec patrzący działają jednocześnie', async ({ page }) => {
    test.setTimeout(90_000);
    await page.getByRole('button', { name: 'Spacer', exact: true }).click();
    await expect(page.getByTestId('scena-3d-status')).toContainText('Spacer:');
    const cdp = await sesjaDotyku(page);
    const joystick = await srodekElementu(page.getByTestId('joystick'));
    const sc = await srodekElementu(page.getByTestId('spacer-rozgladanie'));
    const przed = await kamera(page);
    await dotyk(cdp, 'touchStart', [joystick]);
    await dotyk(cdp, 'touchMove', [{ x: joystick.x, y: joystick.y - 58 }]);
    const palec = { x: sc.x, y: sc.y };
    await dotyk(cdp, 'touchStart', [{ x: joystick.x, y: joystick.y - 58 }, palec]);
    for (let i = 1; i <= 8; i++) {
      await dotyk(cdp, 'touchMove', [
        { x: joystick.x, y: joystick.y - 58 },
        { x: palec.x + i * 12, y: palec.y },
      ]);
      await page.waitForTimeout(60);
    }
    await expect
      .poll(async () => dystans((await kamera(page)).pozycja, przed.pozycja))
      .toBeGreaterThan(0.2);
    const po = await kamera(page);
    const kierunek = (k: Kamera) => Math.atan2(k.cel[0] - k.pozycja[0], k.cel[2] - k.pozycja[2]);
    expect(Math.abs(kierunek(po) - kierunek(przed))).toBeGreaterThan(0.05);
    await dotyk(cdp, 'touchEnd', []);
  });

  test('strona nie przewija się podczas gestu na scenie', async ({ page }) => {
    const cdp = await sesjaDotyku(page);
    const srodek = await srodekSceny(page);
    await przeciagnij(cdp, srodek, { x: srodek.x, y: srodek.y - 80 });
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
    expect(
      await page.getByTestId('scena-3d').evaluate((e) => getComputedStyle(e).touchAction),
    ).toBe('none');
  });
});
