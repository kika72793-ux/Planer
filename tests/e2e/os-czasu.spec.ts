import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E16-02c — oś czasu budowy na wzorcu `budowa-plan` (start 2027-03-01, procedura permit, czas max):
 * pozycja i szerokość paska = daty planu (atrybuty `data-od`/`data-do` oraz geometria ±1 px przy skali
 * dziennej), klik paska otwiera krok w panelu, opóźnienie widoczne kreskowaniem i słowami.
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/budowa-plan.planer.json', import.meta.url),
  'utf8',
);
const OCZEKIWANE = JSON.parse(
  readFileSync(new URL('../wzorcowe/budowa-plan.oczekiwane.json', import.meta.url), 'utf8'),
) as { plan: Record<string, [string, string]> };

const dzien = (d: string) =>
  Date.UTC(
    ...((d.split('-').map(Number) as [number, number, number]).map((v, i) =>
      i === 1 ? v - 1 : v,
    ) as [number, number, number]),
  ) / 86_400_000;

async function otworz(page: Page, dzis: string) {
  await page.clock.setFixedTime(new Date(`${dzis}T10:00:00`));
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'budowa-plan.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await expect(page.getByTestId('plan-budowy')).toBeVisible();
}

const plan = (page: Page) => page.getByTestId('plan-budowy');
const os = (page: Page) => plan(page).getByTestId('os-czasu');

async function otworzOs(page: Page) {
  await plan(page).getByRole('button', { name: 'Pokaż oś czasu' }).click();
  await expect(os(page)).toBeVisible();
  await os(page).getByRole('button', { name: 'Dzień', exact: true }).click();
  await os(page).locator('svg').first().waitFor();
  await os(page).getByTestId('wiersz-etapu').first().click();
}

test('pasek kroku = daty planu: atrybuty i geometria ±1 px przy skali dziennej', async ({
  page,
}) => {
  await otworz(page, '2027-03-10');
  await otworzOs(page);
  const svg = os(page).locator('svg').first();
  const start = (await svg.getAttribute('data-os-start')) as string;
  const px = Number(await svg.getAttribute('data-px-dzien'));
  const etykiety = Number(await svg.getAttribute('data-etykiety-px'));
  expect(px).toBe(16);

  for (const krok of ['ocena-dzialki', 'ksiega-wieczysta', 'wypis-mpzp-wz']) {
    const pasek = os(page).locator(`[data-testid="pasek-planu"][data-id="${krok}"]`);
    const [od, doDnia] = OCZEKIWANE.plan[krok] as [string, string];
    await expect(pasek).toHaveAttribute('data-od', od);
    await expect(pasek).toHaveAttribute('data-do', doDnia);
    const x = Number(await pasek.getAttribute('x'));
    const szer = Number(await pasek.getAttribute('width'));
    expect(Math.abs(x - (etykiety + (dzien(od) - dzien(start)) * px))).toBeLessThanOrEqual(1);
    expect(Math.abs(szer - (dzien(doDnia) - dzien(od)) * px)).toBeLessThanOrEqual(1);
    // Geometria na stronie: szerokość paska w px (obrys) — bez skalowania SVG.
    const ramka = await pasek.boundingBox();
    expect(Math.abs((ramka?.width ?? 0) - szer)).toBeLessThanOrEqual(2);
  }
  // Linia „dziś” leży na dniu dzisiejszym.
  const linia = os(page).getByTestId('linia-dzis');
  await expect(linia).toHaveAttribute('data-dzien', '2027-03-10');
  const x1 = Number(await linia.locator('line').getAttribute('x1'));
  expect(Math.abs(x1 - (etykiety + (dzien('2027-03-10') - dzien(start)) * px))).toBeLessThanOrEqual(
    1,
  );
});

test('klik paska otwiera krok w panelu; klawiatura rozwija etap', async ({ page }) => {
  await otworz(page, '2027-03-10');
  await otworzOs(page);
  await os(page).locator('[data-testid="pasek-planu"][data-id="ksiega-wieczysta"]').click();
  const naglowek = plan(page).getByTestId('krok-ksiega-wieczysta').getByRole('button').first();
  await expect(naglowek).toHaveAttribute('aria-expanded', 'true');
  await expect(naglowek).toBeFocused();

  // Wiersz etapu to przycisk (Enter zwija i rozwija kroki).
  const etap = os(page).getByTestId('wiersz-etapu').first();
  await etap.focus();
  await expect(etap).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Enter');
  await expect(etap).toHaveAttribute('aria-expanded', 'false');
  await expect(os(page).getByTestId('wiersz-kroku')).toHaveCount(0);
});

test('opóźnienie widać kreskowaniem i słowami; faktyczny pasek od dnia rozpoczęcia', async ({
  page,
}) => {
  await otworz(page, '2027-04-10'); // „ocena-dzialki” miała skończyć 2027-03-31
  await otworzOs(page);
  const kreski = os(page).locator('[data-testid="pasek-opoznienia"][data-id="ocena-dzialki"]');
  await expect(kreski).toBeVisible();
  const wiersz = os(page).locator('[data-testid="wiersz-kroku"][data-id="ocena-dzialki"]');
  await expect(wiersz).toHaveAttribute('aria-label', /opóźnienie 10 dni/);
  await expect(wiersz).toContainText('+10 d');

  // Rozpoczęcie kroku w panelu: wypełniony pasek faktyczny od dziś.
  await wiersz.click();
  await plan(page)
    .getByTestId('krok-ocena-dzialki')
    .getByLabel('Status: Ocena działki')
    .selectOption('doing');
  const faktyczny = os(page).locator('[data-testid="pasek-faktyczny"][data-id="ocena-dzialki"]');
  await expect(faktyczny).toHaveAttribute('data-od', '2027-04-10');
});

test('telefon: oś czasu przewijana poziomo, lista kroków dostępna jako odpowiednik', async ({
  page,
  isMobile,
}) => {
  await otworz(page, '2027-03-10');
  // Domyślnie lista (oś zwinięta).
  await expect(plan(page).getByTestId('os-czasu')).toHaveCount(0);
  await expect(plan(page).getByRole('list', { name: 'Etapy budowy' })).toBeVisible();
  await otworzOs(page);
  const przewijanie = os(page).getByTestId('os-czasu-przewijanie');
  const { scroll, klient } = await przewijanie.evaluate((e) => ({
    scroll: e.scrollWidth,
    klient: e.clientWidth,
  }));
  if (isMobile) expect(scroll).toBeGreaterThan(klient);
  await expect(plan(page).getByRole('list', { name: 'Etapy budowy' })).toBeVisible();
});
