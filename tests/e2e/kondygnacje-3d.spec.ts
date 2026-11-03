import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E13-01e — kondygnacje w 3D (wzorzec `dom-3-kondygnacje`: piwnica −2650, parter 0, piętro 3000,
 * ściany 5880, ściana działowa i okno na piętrze). „Pokaż do: Parter” ukrywa piętro i dach
 * (licznik siatek i obwiednie w haku `__scena`), spacer na piętrze ma oczy 1,65 m nad posadzką.
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url),
  'utf8',
);

interface Klatka {
  obiekty: Record<string, { min: number[]; max: number[] }>;
}
interface Hak {
  klatki: Klatka[];
  kondygnacje: { pokazDo: string | null; siatki: number };
  kamera: { pozycja: number[] };
  spacer: { pozycja: number[] } | null;
}
type OknoZHakiem = { __scena?: Hak };

async function wczytajI3d(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'kondygnacje.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as OknoZHakiem).__scena !== undefined);
}

const obiekt3d = (page: Page, id: string) =>
  page.evaluate((i) => {
    const h = (window as unknown as OknoZHakiem).__scena;
    return h?.klatki.at(-1)?.obiekty[i] ?? null;
  }, id);

const wyborKondygnacji = (page: Page) => page.getByTestId('kondygnacje-pokaz-do');

test('„Pokaż do: Parter” ukrywa piętro (ściana działowa) i dach, „Wszystkie” je przywraca', async ({
  page,
}) => {
  await wczytajI3d(page);
  await expect(wyborKondygnacji(page)).toBeVisible();
  await expect(wyborKondygnacji(page)).toHaveValue('');

  // Pełny dom: dwa obiekty (dom i ściana działowa), dach nad 5,88 m, ściana działowa 3,0…5,6 m.
  await expect.poll(async () => (await obiekt3d(page, 'dom-1'))?.max[1] ?? 0).toBeGreaterThan(5.88);
  const dzialowa = await obiekt3d(page, 'sciana-1');
  expect(dzialowa?.min[1]).toBeCloseTo(3, 3);
  expect(dzialowa?.max[1]).toBeCloseTo(5.6, 3);
  const siatkiPelne = await page.evaluate(
    () => (window as unknown as OknoZHakiem).__scena?.kondygnacje.siatki,
  );

  await wyborKondygnacji(page).selectOption({ label: 'Parter' });
  await expect.poll(async () => (await obiekt3d(page, 'dom-1'))?.max[1] ?? 99).toBeCloseTo(2.7, 3);
  await expect.poll(async () => await obiekt3d(page, 'sciana-1')).toBeNull();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.kondygnacje))
    .toEqual({ pokazDo: 'dom-1-parter', siatki: (siatkiPelne ?? 0) - 1 });

  await wyborKondygnacji(page).selectOption({ label: 'Piętro' });
  await expect.poll(async () => (await obiekt3d(page, 'dom-1'))?.max[1] ?? 99).toBeCloseTo(5.6, 3);
  await expect
    .poll(async () => (await obiekt3d(page, 'sciana-1'))?.max[1] ?? 0)
    .toBeCloseTo(5.6, 3);

  await wyborKondygnacji(page).selectOption({ label: 'Wszystkie' });
  await expect.poll(async () => (await obiekt3d(page, 'dom-1'))?.max[1] ?? 0).toBeGreaterThan(5.88);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.kondygnacje))
    .toEqual({ pokazDo: null, siatki: siatkiPelne });
});

test('spacer na piętrze: oczy 1,65 m nad posadzką 3,0 m, w obrysie domu', async ({ page }) => {
  await wczytajI3d(page);
  await wyborKondygnacji(page).selectOption({ label: 'Piętro' });
  await expect.poll(async () => (await obiekt3d(page, 'dom-1'))?.max[1] ?? 99).toBeCloseTo(5.6, 3);
  await page.getByRole('button', { name: 'Spacer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zakończ spacer' })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const h = (window as unknown as OknoZHakiem).__scena;
        return h?.spacer ? h.kamera.pozycja[1] : null;
      }),
    )
    .toBeCloseTo(4.65, 3);
  const pozycja = await page.evaluate(
    () => (window as unknown as OknoZHakiem).__scena?.spacer?.pozycja ?? [],
  );
  // Dom 10 × 10 m w (5000, 10000), ściany 400 mm.
  expect(pozycja[0]).toBeGreaterThan(5400);
  expect(pozycja[0]).toBeLessThan(14600);
  expect(pozycja[1]).toBeGreaterThan(10400);
  expect(pozycja[1]).toBeLessThan(19600);
});

test('dom parterowy nie ma przełącznika „Pokaż do”', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await expect(wyborKondygnacji(page)).toHaveCount(0);
});
