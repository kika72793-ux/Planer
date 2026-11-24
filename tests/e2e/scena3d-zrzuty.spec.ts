import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E3-07 — zrzuty porównawcze sceny 3D (desktop i telefon). Determinizm: stały poziom jakości
 * (`__scena.ustawPoziom`, adaptacja wyłączona w panelu diagnostycznym), stałe okno (profil),
 * czekanie na spokojną scenę (rysowanie na żądanie), nakładki UI zamaskowane.
 * `maxDiffPixelRatio` 0,02: SwiftShader bywa niedeterministyczny w brzegach cieni i krawędziach
 * (antyaliasing), a realna regresja (inna bryła, kolor, kadr) zmienia wielokrotnie więcej pikseli.
 * Aktualizacja wzorców: tests/wzorcowe/README.md („Zrzuty sceny 3D”).
 */

const KATALOG = new URL('../wzorcowe/', import.meta.url);
interface Haki {
  klatki: { numer: number }[];
  ustawPoziom(n: number): void;
}
const hak = <T>(page: Page, f: (h: Haki) => T) =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });

async function wczytaj(page: Page, nazwa: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: `${nazwa}.planer.json`,
    mimeType: 'application/json',
    buffer: readFileSync(new URL(`${nazwa}.planer.json`, KATALOG)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function stabilnaScena(page: Page) {
  let poprzedni = -1;
  let stale = 0;
  for (let i = 0; i < 100 && stale < 4; i++) {
    await page.waitForTimeout(250);
    const numer = await hak(page, (h) => h.klatki[h.klatki.length - 1]?.numer ?? 0);
    stale = numer === poprzedni ? stale + 1 : 0;
    poprzedni = numer;
  }
  expect(stale, 'scena nie uspokoiła się').toBeGreaterThanOrEqual(4);
}

/** Otwiera aplikację z panelem diagnostycznym, wyłącza adaptację i wymusza stały poziom. */
async function przygotuj(page: Page, nazwa?: string) {
  await page.goto('/?diagnostyka=1');
  await expect(przycisk(page, '3D')).toBeVisible();
  if (nazwa) await wczytaj(page, nazwa);
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  const panel = page.getByTestId('diagnostyka-3d');
  const szczegoly = panel.getByRole('button', { name: 'Szczegóły', exact: true });
  if ((await szczegoly.getAttribute('aria-expanded')) !== 'true') await szczegoly.click();
  await panel.getByRole('checkbox', { name: 'Adaptacja jakości' }).uncheck();
  await szczegoly.click();
  await hak(page, (h) => h.ustawPoziom(2));
  await przycisk(page, 'Dopasuj widok').click();
  await stabilnaScena(page);
}

async function zrzut(page: Page, plik: string) {
  const maski = ['diagnostyka-3d', 'scena-3d-status', 'joystick'].map((id) => page.getByTestId(id));
  await expect(page.getByTestId('scena-3d')).toHaveScreenshot(plik, {
    mask: maski,
    maxDiffPixelRatio: 0.02,
    animations: 'disabled',
  });
}

test.describe('zrzuty sceny 3D (E3-07)', () => {
  test.describe.configure({ timeout: 90_000 });

  test('demo z orbity po „Dopasuj widok”', async ({ page }) => {
    await przygotuj(page);
    await zrzut(page, 'demo-orbita.png');
  });

  test('wzorzec modele-3d z orbity', async ({ page }) => {
    await przygotuj(page, 'modele-3d');
    await zrzut(page, 'modele-3d-orbita.png');
  });

  test('ujęcie ze spaceru po starcie', async ({ page }) => {
    await przygotuj(page, 'spacer-dom-drzwi-800-i-okno');
    await przycisk(page, 'Spacer').click();
    await page.waitForFunction(() =>
      Boolean((window as never as { __scena?: { spacer: unknown } }).__scena?.spacer),
    );
    await stabilnaScena(page);
    await zrzut(page, 'spacer-start.png');
  });
});
