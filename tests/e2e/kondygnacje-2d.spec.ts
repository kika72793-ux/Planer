import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E13-01c — przełącznik kondygnacji w rzucie 2D. Piętro wchodzi z wzorca `dom-3-kondygnacje`
 * (piwnica, parter, piętro; ściana działowa i okno na piętrze, drzwi na parterze).
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url),
  'utf8',
);

interface Zapisany {
  objects: {
    id: string;
    type: string;
    floor?: string;
    walls?: { openings: { id: string; kind: string; floor?: string }[] }[];
  }[];
}

async function wczytaj(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'kondygnacje.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapisz(page: Page): Promise<Zapisany> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return JSON.parse(tekst) as Zapisany;
}

const kondygnacja = (page: Page, nazwa: string) =>
  page.getByTestId('przelacznik-kondygnacji').getByRole('button', { name: nazwa, exact: true });
const sciana = (page: Page, id: string) => page.locator(`[data-testid="obiekt"][data-id="${id}"]`);

test('bez dodatkowej kondygnacji nie ma przełącznika', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(page.getByTestId('przelacznik-kondygnacji')).toHaveCount(0);
});

test('ściana działowa piętra: niewidoczna na parterze, wraca po przełączeniu', async ({ page }) => {
  await wczytaj(page);
  await expect(page.getByTestId('przelacznik-kondygnacji')).toBeVisible();
  await expect(kondygnacja(page, 'Parter')).toHaveAttribute('aria-pressed', 'true');
  await expect(sciana(page, 'sciana-1')).toHaveCount(0);
  await expect(sciana(page, 'dom-1').getByTestId('drzwi')).toHaveCount(1);
  await expect(sciana(page, 'dom-1').getByTestId('okno')).toHaveCount(0);

  await kondygnacja(page, 'Piętro').click();
  await expect(sciana(page, 'sciana-1')).toHaveCount(1);
  await expect(sciana(page, 'dom-1').getByTestId('okno')).toHaveCount(1);
  await expect(sciana(page, 'dom-1').getByTestId('drzwi')).toHaveCount(0);

  await kondygnacja(page, 'Parter').click();
  await expect(sciana(page, 'sciana-1')).toHaveCount(0);
});

test('nowa ściana działowa i okno na piętrze mają floor piętra', async ({ page }) => {
  await wczytaj(page);
  await kondygnacja(page, 'Piętro').click();

  await page.getByRole('button', { name: 'Dodaj: ściana działowa' }).click();
  await expect(sciana(page, 'sciana-2')).toHaveAttribute('data-zaznaczony', 'true');

  await sciana(page, 'dom-1').click({ position: { x: 3, y: 3 }, force: true });
  const panel = page.getByTestId('panel-obiektu');
  await expect(panel).toContainText('dom', { ignoreCase: true });
  await panel.getByRole('button', { name: /^Dodaj okno — ściana wschodnia/ }).click();

  const plik = await zapisz(page);
  expect(plik.objects.find((o) => o.id === 'sciana-2')?.floor).toBe('dom-1-pietro');
  const okna = (plik.objects.find((o) => o.id === 'dom-1')?.walls ?? []).flatMap((s) =>
    s.openings.filter((o) => o.kind === 'window'),
  );
  expect(okna.filter((o) => o.floor === 'dom-1-pietro')).toHaveLength(2);

  await kondygnacja(page, 'Parter').click();
  await expect(sciana(page, 'sciana-2')).toHaveCount(0);
});
