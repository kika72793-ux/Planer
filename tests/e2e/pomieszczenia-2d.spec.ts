import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/*
 * E13-02c — pomieszczenia aktywnej kondygnacji w rzucie 2D (wzorce `pomieszczenia-*`): wypełnienie
 * i etykieta „nazwa + m²”, zaznaczanie pokoju kliknięciem, kontrast etykiet w obu motywach.
 */

const wzorzec = (nazwa: string) =>
  readFileSync(new URL(`../wzorcowe/${nazwa}.planer.json`, import.meta.url), 'utf8');

async function wczytaj(page: Page, nazwa: string) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: `${nazwa}.planer.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(wzorzec(nazwa)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const pokoje = (page: Page) => page.getByTestId('pokoj');

test('dom bez podziału: bez pomieszczeń, zostaje nazwa domu', async ({ page }) => {
  await wczytaj(page, 'pomieszczenia-prostokat-bez-scian');
  await expect(page.getByTestId('etykieta-obiektu').first()).toBeVisible();
  await expect(pokoje(page)).toHaveCount(0);
});

test('ściany działowe dzielą dom na trzy pokoje z metrażem; klik zaznacza pokój', async ({
  page,
}) => {
  await wczytaj(page, 'pomieszczenia-prostokat-3-pokoje');
  await expect(pokoje(page)).toHaveCount(3);
  const etykiety = pokoje(page).locator('title');
  await expect(etykiety.first()).toContainText('25,56 m²');
  await expect(etykiety.nth(1)).toContainText(/19,4[23] m²/);
  await expect(etykiety.nth(2)).toContainText(/19,4[23] m²/);

  await pokoje(page).first().click();
  await expect(pokoje(page).first()).toHaveAttribute('data-zaznaczony', 'true');
  await expect(pokoje(page).nth(1)).not.toHaveAttribute('data-zaznaczony', 'true');
  await expect(page.locator('[data-testid="obiekt"][data-id="dom-1"]')).toHaveAttribute(
    'data-zaznaczony',
    'true',
  );

  await pokoje(page).nth(1).click();
  await expect(pokoje(page).first()).not.toHaveAttribute('data-zaznaczony', 'true');
  await expect(pokoje(page).nth(1)).toHaveAttribute('data-zaznaczony', 'true');
});

test('pomieszczenia piętra: wzorzec 3-kondygnacyjny nie rysuje pokoi podkładu', async ({
  page,
}) => {
  await wczytaj(page, 'dom-3-kondygnacje');
  // Parter: jeden pokój z nadpisaniem „Salon”; przełączenie na piętro — inny zestaw, bez podkładu.
  await expect(pokoje(page).locator('title').first()).toContainText('Salon');
  await page
    .getByTestId('przelacznik-kondygnacji')
    .getByRole('button', { name: 'Piętro', exact: true })
    .click();
  await expect(pokoje(page).locator('title').first()).not.toContainText('Salon');
  await expect(page.getByTestId('podklad-kondygnacji')).toHaveCount(0);
});

type Rgb = readonly [number, number, number];
async function kolor(e: Locator, w: 'fill'): Promise<Rgb> {
  return e.evaluate((el, wl) => {
    const kanwa = document.createElement('canvas');
    kanwa.width = kanwa.height = 1;
    const k = kanwa.getContext('2d', { willReadFrequently: true });
    if (!k) throw new Error('Brak kanwy');
    k.fillStyle = getComputedStyle(el)[wl];
    k.fillRect(0, 0, 1, 1);
    const d = k.getImageData(0, 0, 1, 1).data;
    return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0] as const;
  }, w);
}
const jasnosc = (c: Rgb) => {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const kontrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [jasnosc(a), jasnosc(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

for (const schemat of ['light', 'dark'] as const) {
  test.describe(`motyw ${schemat}`, () => {
    test.use({ colorScheme: schemat });
    test('etykieta pokoju ma kontrast ≥ 4,5 : 1 z jego wypełnieniem', async ({
      page,
      isMobile,
    }) => {
      await wczytaj(page, 'pomieszczenia-prostokat-3-pokoje');
      // Na telefonie pokoje są za małe na etykiety — przybliżamy (dom leży blisko środka działki).
      if (isMobile) {
        for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Przybliż' }).click();
      }
      await expect(pokoje(page)).toHaveCount(3);
      const n = 3;
      let sprawdzone = 0;
      for (let i = 0; i < n; i++) {
        const pokoj = pokoje(page).nth(i);
        if ((await pokoj.getByTestId('etykieta-pokoju').count()) === 0) continue;
        sprawdzone++;
        const tlo = await kolor(pokoj.locator('path'), 'fill');
        const tekst = await kolor(pokoj.getByTestId('etykieta-pokoju'), 'fill');
        expect(kontrast(tekst, tlo)).toBeGreaterThanOrEqual(4.5);
      }
      expect(sprawdzone).toBeGreaterThan(0);
    });
  });
}
