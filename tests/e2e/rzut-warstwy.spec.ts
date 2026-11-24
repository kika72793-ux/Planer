import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E22-10b — „Warstwy” przy rzucie: przełączniki (`role="switch"`), preferencja urządzenia
 * (localStorage, nie projekt), przy wyłączonym „Rysunek dla profesjonalisty” rzut jak dotąd.
 * Wzorzec `meble-kolizje` ma meble na parterze.
 */

const PLIK = readFileSync(
  new URL('../wzorcowe/meble-kolizje.planer.json', import.meta.url),
  'utf8',
);
const KLUCZ_WARSTW = 'planer-dzialki:warstwy-rzutu';

async function wczytaj(page: Page, pref?: unknown) {
  if (pref !== undefined) {
    await page.addInitScript((p) => {
      if (localStorage.getItem('planer-dzialki:funkcje') === null)
        localStorage.setItem('planer-dzialki:funkcje', JSON.stringify(p));
    }, pref);
  }
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'meble.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(PLIK),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const meble = (page: Page) => page.getByTestId('mebel');

async function zapisany(page: Page): Promise<string> {
  const pobranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return readFileSync((await (await pobranie).path()) ?? '', 'utf8');
}

test('ukrycie mebli: znikają z SVG, po przeładowaniu dalej ukryte, projekt bez zmian', async ({
  page,
}) => {
  await wczytaj(page);
  await expect(meble(page).first()).toBeVisible();
  const przed = await zapisany(page);

  const przycisk = page.getByRole('button', { name: /^Warstwy( \(|$)/ });
  await expect(przycisk).toBeVisible();
  await przycisk.click();
  const grupa = page.getByRole('group', { name: 'Warstwy rzutu' });
  const przelacznik = grupa.getByRole('switch', { name: 'Meble' });
  await expect(przelacznik).toHaveAttribute('aria-checked', 'true');
  // Domyślnie wymiary wewnętrzne są wyłączone (nowa warstwa tylko dla PDF i DXF).
  await expect(grupa.getByRole('switch', { name: /Wymiary wewnętrzne/ })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  if ((page.viewportSize()?.width ?? 1000) < 640) {
    expect((await przelacznik.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  await przelacznik.click();
  await expect(przelacznik).toHaveAttribute('aria-checked', 'false');
  await expect(meble(page)).toHaveCount(0);
  // E22-14f2: przycisk pokazuje, ile warstw jest schowanych.
  await expect(przycisk).toHaveAccessibleName('Warstwy (1 ukryta)');

  // Preferencja urządzenia: w localStorage, nie w projekcie; historia bez wpisów.
  const zapis = await page.evaluate((k) => localStorage.getItem(k), KLUCZ_WARSTW);
  expect(zapis).not.toBeNull();
  expect(JSON.parse(zapis as string).w).not.toContain('meble');
  await expect(page.getByRole('button', { name: /^Cofnij/ })).toBeDisabled();
  expect(await zapisany(page)).toBe(przed);

  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'meble.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(PLIK),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByRole('button', { name: /^Warstwy( \(|$)/ }).click();
  await expect(
    page.getByRole('group', { name: 'Warstwy rzutu' }).getByRole('switch', { name: 'Meble' }),
  ).toHaveAttribute('aria-checked', 'false');
  await expect(meble(page)).toHaveCount(0);

  // Ponowne włączenie przywraca meble.
  await page
    .getByRole('group', { name: 'Warstwy rzutu' })
    .getByRole('switch', { name: 'Meble' })
    .click();
  await expect(meble(page).first()).toBeVisible();
});

test('wymiary i siatka: ukrycie chowa ich elementy; Esc zamyka listę i oddaje fokus', async ({
  page,
}) => {
  await wczytaj(page);
  await page.getByRole('button', { name: /^Warstwy( \(|$)/ }).click();
  const grupa = page.getByRole('group', { name: 'Warstwy rzutu' });
  await grupa.getByRole('switch', { name: 'Podkład' }).click();
  await grupa.getByRole('switch', { name: 'Siatka' }).click();
  await expect(grupa.getByRole('switch', { name: 'Siatka' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await page.keyboard.press('Escape');
  await expect(grupa).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Warstwy( \(|$)/ })).toBeFocused();
});

test('telefon 360 px: lista warstw mieści się, bez poziomego przewijania', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await wczytaj(page);
  await page.getByRole('button', { name: /^Warstwy( \(|$)/ }).click();
  const grupa = page.getByRole('group', { name: 'Warstwy rzutu' });
  await expect(grupa).toBeVisible();
  const ramka = await grupa.boundingBox();
  expect((ramka?.x ?? -1) + (ramka?.width ?? 0)).toBeLessThanOrEqual(360);
  expect(ramka?.x).toBeGreaterThanOrEqual(0);
  const przewijanie = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(przewijanie).toBeLessThanOrEqual(0);
});

test('wyłączone „Rysunek dla profesjonalisty”: brak przycisku, rzut jak dotąd mimo zapisu', async ({
  page,
}) => {
  await page.addInitScript((k) => {
    localStorage.setItem(k, JSON.stringify({ v: 1, w: ['wymiary', 'siatka'] }));
  }, KLUCZ_WARSTW);
  await wczytaj(page, { v: 1, wyl: ['rysunek-pro'] });
  await expect(meble(page).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Warstwy( \(|$)/ })).toHaveCount(0);
});
