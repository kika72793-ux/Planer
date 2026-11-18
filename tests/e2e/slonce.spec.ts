import { expect, test, type Page } from '@playwright/test';

/**
 * E9-02: nakładka „Słońce i cień” — data i godzina → azymut i wysokość słońca w scenie.
 * W buildzie e2e data początkowa jest stała (21.06.2026), godzina 12:00, działka bez
 * `origin2180` → środek Polski (52°N 19°E).
 */

interface SloncePomiar {
  azymut: number;
  wysokosc: number;
}
const slonce = (page: Page) =>
  page.evaluate(() => (window as never as { __scena: { slonce: SloncePomiar } }).__scena.slonce);
const liczbaKlatek = (page: Page) =>
  page.evaluate(
    () => (window as never as { __scena: { klatki: unknown[] } }).__scena.klatki.length,
  );

/** Czeka, aż scena przestanie rysować klatki (SwiftShader: kolejka GPU z pierwszych klatek). */
async function sceneSpokojna(page: Page) {
  let poprzedni = -1;
  let stale = 0;
  for (let i = 0; i < 100 && stale < 3; i++) {
    await page.waitForTimeout(250);
    const n = await liczbaKlatek(page);
    stale = n === poprzedni ? stale + 1 : 0;
    poprzedni = n;
  }
  expect(stale, 'scena nie uspokoiła się').toBeGreaterThanOrEqual(3);
}

/** Zmiana słońca przelicza niebo i cienie — na programowym GL trwa dłużej niż domyślne 5 s. */
const DLUGO = { timeout: 20_000 };

async function otworz3D(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  await sceneSpokojna(page);
  // Na wąskim i niskim ekranie panel słońca jest zwinięty pod przyciskiem „Słońce” (E20-06, E23-04b).
  const rozwin = page.getByTestId('slonce-przycisk');
  if (await rozwin.isVisible()) await rozwin.click();
}

test.describe('słońce i cień (E9-02)', () => {
  test.setTimeout(90_000);
  test('domyślnie 21.06.2026 12:00; zmiana godziny 9:00 → 17:00 zmienia azymut (rano < 180°, wieczorem > 180°)', async ({
    page,
  }) => {
    const bledy: string[] = [];
    page.on('pageerror', (e) => bledy.push(e.message));
    await otworz3D(page);
    const panel = page.getByTestId('slonce-panel');
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('slonce-data')).toHaveValue('2026-06-21');
    await expect(page.getByTestId('slonce-godzina')).toHaveValue('720');
    await expect(page.getByTestId('slonce-godzina-wartosc')).toHaveText('12:00');
    const poludnie = await slonce(page);
    // Wysokość w południe zegarowe 21 czerwca na 52°N: 90° − 52° + 23,44° − kilka stopni do południa słonecznego.
    expect(poludnie.wysokosc).toBeGreaterThan(55);
    expect(poludnie.wysokosc).toBeLessThan(62);

    const suwak = page.getByTestId('slonce-godzina');
    // Klawiatura: Home → 00:00, strzałka w prawo → +15 min, End → 23:45 (każda zmiana to rekompilacja nieba).
    await suwak.focus();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('slonce-godzina-wartosc')).toHaveText('00:00');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('slonce-godzina-wartosc')).toHaveText('00:15');
    await page.keyboard.press('End');
    await expect(page.getByTestId('slonce-godzina-wartosc')).toHaveText('23:45');
    await suwak.fill('540');
    await expect(page.getByTestId('slonce-godzina-wartosc')).toHaveText('09:00');
    await expect.poll(async () => (await slonce(page)).azymut, DLUGO).toBeLessThan(180);
    const rano = await slonce(page);
    expect(rano.azymut).toBeGreaterThan(90);
    expect(rano.wysokosc).toBeGreaterThan(30);

    const klatkiPrzed = await liczbaKlatek(page);
    await suwak.fill('1020');
    await expect(page.getByTestId('slonce-godzina-wartosc')).toHaveText('17:00');
    await expect.poll(async () => (await slonce(page)).azymut, DLUGO).toBeGreaterThan(180);
    const wieczor = await slonce(page);
    expect(wieczor.azymut).toBeLessThan(290);
    expect(wieczor.wysokosc).toBeGreaterThan(20);
    // Zmiana słońca przerysowuje scenę (rysowanie na żądanie).
    await expect.poll(() => liczbaKlatek(page), DLUGO).toBeGreaterThan(klatkiPrzed);
    await expect(page.getByTestId('slonce-opis')).toContainText('azymut');
    expect(bledy).toEqual([]);
  });

  test('data: zimą słońce w południe jest dużo niżej niż latem; noc — pod horyzontem', async ({
    page,
  }) => {
    await otworz3D(page);
    const latem = await slonce(page);
    await page.getByTestId('slonce-data').fill('2026-12-21');
    await expect
      .poll(async () => (await slonce(page)).wysokosc, DLUGO)
      .toBeLessThan(latem.wysokosc - 30);
    await page.getByTestId('slonce-godzina').fill('0');
    await expect.poll(async () => (await slonce(page)).wysokosc, DLUGO).toBeLessThan(0);
    await expect(page.getByTestId('slonce-opis')).toContainText('noc');
    await expect(page.getByTestId('scena-3d')).toBeVisible();
  });

  test('nakładka działa dotykiem / myszą: kliknięcie w prawą część suwaka ustawia późniejszą godzinę', async ({
    page,
  }, info) => {
    await otworz3D(page);
    const suwak = page.getByTestId('slonce-godzina');
    const ramka = await suwak.boundingBox();
    expect(ramka).not.toBeNull();
    const x = (ramka?.x ?? 0) + (ramka?.width ?? 0) * 0.85;
    const y = (ramka?.y ?? 0) + (ramka?.height ?? 0) / 2;
    if (info.project.name === 'telefon') await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect.poll(async () => Number(await suwak.inputValue()), DLUGO).toBeGreaterThan(900);
    await expect.poll(async () => (await slonce(page)).azymut, DLUGO).toBeGreaterThan(200);
  });

  test('nakładka mieści się w widoku i nie zasłania przycisków sceny; znika w spacerze', async ({
    page,
  }) => {
    await otworz3D(page);
    const scena = await page.getByTestId('scena-3d').boundingBox();
    const panel = await page.getByTestId('slonce-panel').boundingBox();
    const przycisk = await page.getByRole('button', { name: 'Spacer', exact: true }).boundingBox();
    expect(scena && panel && przycisk).toBeTruthy();
    if (scena && panel && przycisk) {
      expect(panel.x).toBeGreaterThanOrEqual(scena.x - 1);
      expect(panel.x + panel.width).toBeLessThanOrEqual(scena.x + scena.width + 1);
      expect(panel.y + panel.height).toBeLessThanOrEqual(scena.y + scena.height + 1);
      const nachodzi =
        panel.x < przycisk.x + przycisk.width &&
        panel.x + panel.width > przycisk.x &&
        panel.y < przycisk.y + przycisk.height &&
        panel.y + panel.height > przycisk.y;
      expect(nachodzi).toBe(false);
    }
    await page.getByRole('button', { name: 'Spacer', exact: true }).click();
    await expect(page.getByTestId('slonce-panel')).toBeHidden();
  });
});
