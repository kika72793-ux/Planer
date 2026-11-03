import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E13-03d — schody i stolarka w 3D (wzorzec `dom-3-kondygnacje`, zmodyfikowany: drzwi parteru na
 * środku wejścia x = 10 m, schody parteru na osi wejścia, na wprost drzwi). Pieszy startuje od drogi
 * (środek boku y = 0), idzie na północ (W): przez drzwi do wnętrza, gdzie zatrzymują go schody.
 */

interface Wzorzec {
  objects: {
    id: string;
    type: string;
    walls?: { openings: { id: string; at: number; hinge?: string; swing?: string }[] }[];
    floors?: { id: string; stairs: { pos: number[] }[] }[];
  }[];
}

function wzorzec(): string {
  const d = JSON.parse(
    readFileSync(new URL('../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url), 'utf8'),
  ) as Wzorzec;
  const dom = d.objects.find((o) => o.type === 'house');
  const drzwi = dom?.walls?.[0]?.openings.find((o) => o.id === 'drzwi-1');
  if (drzwi) drzwi.at = 4500; // x = 9500…10500 — środek 10 m
  const parter = dom?.floors?.find((f) => f.id === 'dom-1-parter');
  const schody = parter?.stairs[0];
  if (schody) schody.pos = [5000, 3000]; // lokalnie → (10000, 13000), bieg w +x
  return JSON.stringify(d);
}

interface Pieszy {
  pozycja: [number, number];
}
type Okno = { __scena?: { spacer: Pieszy | null } };

async function wejdzWSpacer(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'schody.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(wzorzec()),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as Okno).__scena !== undefined);
  await page.getByRole('button', { name: 'Spacer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zakończ spacer' })).toBeVisible();
}

const pozycja = (page: Page) =>
  page.evaluate(() => (window as unknown as Okno).__scena?.spacer?.pozycja ?? null);

test('spacer: drzwi są przechodnie, schody na wprost drzwi zatrzymują pieszego', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Ruch klawiszami — telefon ma osobne testy joysticka (spacer.spec.ts).');
  test.setTimeout(180_000);
  await wejdzWSpacer(page);
  // Start: środek boku drogi, odsunięty o 1,5 m, patrzy na północ (+y).
  await expect.poll(async () => (await pozycja(page))?.[0] ?? 0).toBeCloseTo(10000, -1);
  await page.getByTestId('scena-3d').focus();
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyW');
  // Przez drzwi (ściana y = 10000…10400) do wnętrza.
  await expect
    .poll(async () => (await pozycja(page))?.[1] ?? 0, { timeout: 90_000 })
    .toBeGreaterThan(10600);
  // Dalej zatrzymują go schody (pierwszy stopień od y = 13000, promień pieszego 250).
  await expect
    .poll(async () => (await pozycja(page))?.[1] ?? 0, { timeout: 90_000 })
    .toBeGreaterThan(12600);
  await page.waitForTimeout(1500);
  const stoi = await pozycja(page);
  await page.waitForTimeout(800);
  const nadal = await pozycja(page);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('Shift');
  expect(nadal?.[1]).toBeCloseTo(stoi?.[1] ?? 0, 0);
  expect(nadal?.[1]).toBeLessThanOrEqual(12750 + 1);
  expect(nadal?.[1]).toBeGreaterThan(12600);
});
