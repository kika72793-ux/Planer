import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E13-03a — kierunek otwierania drzwi: łuk skrzydła w 2D dla drzwi ściany działowej (piętro)
 * i drzwi zewnętrznych (parter) z wzorca `dom-3-kondygnacje`; odczyt geometrii łuku z
 * atrybutów `data-*` ścieżki; zmiana z panelu to jedna operacja (jedno „Cofnij”).
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url),
  'utf8',
);

async function wczytaj(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'drzwi.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const obiekt = (page: Page, id: string) => page.locator(`[data-testid="obiekt"][data-id="${id}"]`);
const panel = (page: Page) => page.getByTestId('panel-obiektu');
const luk = (page: Page, id: string) => obiekt(page, id).getByTestId('luk-drzwi');

async function geometria(page: Page, id: string) {
  const l = luk(page, id);
  return {
    zawias: await l.getAttribute('data-zawias'),
    zamkniete: await l.getAttribute('data-zamkniete'),
    otwarte: await l.getAttribute('data-otwarte'),
  };
}

test('drzwi ściany działowej: zawiasy i kierunek zmieniają łuk, jedno „Cofnij”', async ({
  page,
}) => {
  await wczytaj(page);
  await page
    .getByTestId('przelacznik-kondygnacji')
    .getByRole('button', { name: 'Piętro', exact: true })
    .click();
  // Wzorzec: ściana pionowa x = 10000 (y 10400…19600), drzwi at 3000, szer. 800, zawiasy na końcu, w lewo.
  const przed = await geometria(page, 'sciana-1');
  expect(przed.zawias).toBe('10000,14200');
  expect(przed.zamkniete).toBe('10000,13400');
  expect(przed.otwarte).toBe('9200,14200');

  await obiekt(page, 'sciana-1').getByTestId('pas-sciany').first().click();
  const zawiasy = panel(page).getByRole('group', { name: 'Drzwi drzwi-w1: zawiasy' });
  const otwieranie = panel(page).getByRole('group', { name: 'Drzwi drzwi-w1: otwieranie' });
  await expect(zawiasy.getByRole('button', { name: 'Zawiasy: koniec' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await zawiasy.getByRole('button', { name: 'Zawiasy: początek' }).click();
  const po1 = await geometria(page, 'sciana-1');
  expect(po1.zawias).toBe('10000,13400');
  expect(po1.otwarte).toBe('9200,13400');

  await otwieranie.getByRole('button', { name: 'W prawo' }).click();
  expect((await geometria(page, 'sciana-1')).otwarte).toBe('10800,13400');

  // Każda zmiana to jedna operacja: jedno „Cofnij” przywraca poprzedni łuk.
  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  expect((await geometria(page, 'sciana-1')).otwarte).toBe('9200,13400');
  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  expect(await geometria(page, 'sciana-1')).toEqual(przed);
});

test('drzwi zewnętrzne: „na zewnątrz” odwraca łuk, „bez skrzydła” go usuwa', async ({ page }) => {
  await wczytaj(page);
  // Parter: ściana 0 domu (y = 10000), drzwi at 4000, szer. 1000, zawiasy z lewej, do środka.
  const przed = await geometria(page, 'dom-1');
  expect(przed.zawias).toBe('9000,10000');
  expect(przed.otwarte).toBe('9000,11000');

  await page.getByTestId('pokoj').first().click(); // klik w pokój zaznacza dom
  const wiersz = panel(page).getByTestId('otwor-drzwi-1');
  await wiersz.getByRole('button', { name: 'Na zewnątrz' }).click();
  expect((await geometria(page, 'dom-1')).otwarte).toBe('9000,9000');

  await wiersz.getByRole('button', { name: 'Bez skrzydła' }).click();
  await expect(luk(page, 'dom-1')).toHaveCount(0);
  await expect(wiersz.getByRole('button', { name: 'Bez skrzydła' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  expect((await geometria(page, 'dom-1')).otwarte).toBe('9000,9000');
});
