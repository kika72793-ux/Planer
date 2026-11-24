import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E16-03c — suwak „na dzień” w 3D (wzorzec `budowa-plan`: start 2027-03-01, procedura permit, czas max).
 * Widok budowy odczytujemy w haku `__scena.budowa` (części, które dostała scena).
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/budowa-plan.planer.json', import.meta.url),
  'utf8',
);

interface Hak {
  budowa: { aktywna: boolean; etapId: string | null; czesci: string[] };
}
type OknoZHakiem = { __scena?: Hak };

const dzien = (d: string) => {
  const [r, m, dz] = d.split('-').map(Number) as [number, number, number];
  return Date.UTC(r, m - 1, dz) / 86_400_000;
};

async function wczytaj(page: Page, projekt?: string) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (projekt) {
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: 'budowa-plan.planer.json',
      mimeType: 'application/json',
      buffer: Buffer.from(projekt),
    });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  }
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as OknoZHakiem).__scena !== undefined);
}

const suwak = (page: Page) => page.getByRole('slider', { name: 'Dzień budowy' });
const budowa = (page: Page) =>
  page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.budowa);

async function ustawDzien(page: Page, data: string) {
  const od = (await suwak(page).getAttribute('data-od')) as string;
  await suwak(page).fill(String(dzien(data) - dzien(od) + dzien(od)));
  await expect(suwak(page)).toHaveAttribute('data-dzien', data);
}

test('na dzień w trakcie stanu surowego otwartego: brak dachu i szyb; „następny etap” ×2 pokazuje dach', async ({
  page,
}) => {
  await wczytaj(page, WZORZEC);
  await expect(suwak(page)).toBeVisible();
  // Suwak nietknięty — pełny dom (jak w E16-03b), widok „na dzień” dopiero po ruchu suwaka.
  expect((await budowa(page))?.aktywna).toBe(false);
  await ustawDzien(page, '2028-11-20');
  await expect(suwak(page)).toHaveAttribute('aria-valuetext', /listopada 2028 — .*surowy otwarty/i);
  await expect.poll(async () => (await budowa(page))?.etapId).toBe('stan-surowy-otwarty');
  const przed = await budowa(page);
  expect(przed?.aktywna).toBe(true);
  expect(przed?.czesci).not.toContain('dach');
  expect(przed?.czesci).not.toContain('szyby');

  const nastepny = page.getByRole('button', { name: 'Następny etap' });
  await nastepny.click();
  await nastepny.click();
  await expect.poll(async () => (await budowa(page))?.czesci).toContain('dach');
});

test('„poprzedni etap” i przełącznik plan / faktycznie', async ({ page }) => {
  await wczytaj(page, WZORZEC);
  await ustawDzien(page, '2028-11-20');
  const dzienPrzed = await suwak(page).getAttribute('data-dzien');
  await page.getByRole('button', { name: 'Poprzedni etap' }).click();
  expect(await suwak(page).getAttribute('data-dzien')).not.toBe(dzienPrzed);
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Faktycznie: nic nie zostało zrobione — scena pokazuje sam początek budowy, bez dachu.
  await page.getByRole('button', { name: 'Faktycznie' }).click();
  await ustawDzien(page, '2029-03-01');
  await expect.poll(async () => (await budowa(page))?.czesci ?? []).not.toContain('dach');
});

test('klawiatura: strzałki, Home i End zmieniają dzień', async ({ page }) => {
  await wczytaj(page, WZORZEC);
  const s = suwak(page);
  await ustawDzien(page, '2028-11-20');
  await s.focus();
  await page.keyboard.press('ArrowRight');
  await expect(s).toHaveAttribute('data-dzien', '2028-11-21');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(s).toHaveAttribute('data-dzien', '2028-11-19');
  await page.keyboard.press('Home');
  await expect(s).toHaveAttribute('data-dzien', (await s.getAttribute('data-od')) as string);
  await page.keyboard.press('End');
  await expect(s).toHaveAttribute('data-dzien', (await s.getAttribute('data-do')) as string);
});

test('projekt bez planu budowy: brak suwaka', async ({ page }) => {
  await wczytaj(page);
  await expect(page.getByTestId('suwak-budowy')).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Dzień budowy' })).toHaveCount(0);
});

test('telefon: cele dotyku suwaka i przycisków etapów ≥ 44 px', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await wczytaj(page, WZORZEC);
  const elementy = [
    suwak(page),
    page.getByRole('button', { name: 'Poprzedni etap' }),
    page.getByRole('button', { name: 'Następny etap' }),
    page.getByRole('button', { name: 'Plan', exact: true }),
    page.getByRole('button', { name: 'Faktycznie' }),
  ];
  for (const e of elementy) {
    expect((await e.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});
