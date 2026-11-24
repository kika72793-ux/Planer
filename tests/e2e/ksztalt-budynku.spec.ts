import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/**
 * E2-11 (ADR-020), interfejs: kształt budynku (prostokąt / „L”), potwierdzenie usunięcia
 * otworów i zmiany dachu, jedno „Cofnij” przywracające wszystko, obrys z pliku do odczytu.
 * Dom demo: 10 × 10 m, dach dwuspadowy, drzwi-1 na ścianie 2 (północnej) przy x = 4–5 m.
 */
const panel = (page: Page) => page.getByTestId('panel-obiektu');
const dom = (page: Page) => page.locator('[data-testid="obiekt"][data-id="dom-1"]');

/** Liczba wierzchołków narysowanego obrysu domu (polecenia M/L ścieżki SVG). */
async function wierzcholkiRzutu(page: Page): Promise<number> {
  const d = await dom(page).getByTestId('obrys-obiektu').getAttribute('d');
  return (d?.match(/[ML]/g) ?? []).length;
}

const radio = (page: Page, nazwa: 'prostokąt' | '„L”') =>
  panel(page).getByRole('radio', { name: nazwa, exact: true });
const potwierdzenie = (page: Page) => page.getByRole('alertdialog');
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ });

async function wpisz(page: Page, etykieta: string, tekst: string) {
  const pole = panel(page).getByLabel(etykieta, { exact: true });
  await pole.click();
  await pole.fill(tekst);
  await pole.press('Enter');
}

async function zapisz(page: Page): Promise<Record<string, unknown>> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8'));
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panel(page)).toBeVisible();
});

test('prostokąt → „L”: potwierdzenie zmiany dachu, 6 ścian i obrys na rzucie, jedno cofnij', async ({
  page,
}) => {
  await expect(radio(page, 'prostokąt')).toBeChecked();
  await expect(page.getByTestId('sciana-3')).toBeVisible();
  await expect(page.getByTestId('sciana-4')).toHaveCount(0);
  expect(await wierzcholkiRzutu(page)).toBe(4);

  // Dach dwuspadowy nie jest dozwolony dla „L” — zmiana wymaga zgody; anulowanie nic nie zmienia.
  await radio(page, '„L”').click();
  await expect(potwierdzenie(page)).toBeVisible();
  await expect(potwierdzenie(page)).toContainText('dwuspadowy na płaski');
  await potwierdzenie(page).getByRole('button', { name: 'Anuluj' }).click();
  await expect(potwierdzenie(page)).toHaveCount(0);
  await expect(radio(page, 'prostokąt')).toBeChecked();
  await expect(page.getByTestId('sciana-4')).toHaveCount(0);
  expect(await wierzcholkiRzutu(page)).toBe(4);

  await radio(page, '„L”').click();
  await potwierdzenie(page).getByRole('button', { name: 'Zmień kształt' }).click();
  await expect(potwierdzenie(page)).toHaveCount(0);
  await expect(radio(page, '„L”')).toBeChecked();
  for (let k = 0; k < 6; k++) await expect(page.getByTestId(`sciana-${k}`)).toBeVisible();
  await expect(page.getByTestId('sciana-6')).toHaveCount(0);
  expect(await wierzcholkiRzutu(page)).toBe(6);
  // Drzwi zostały w tym samym miejscu domu — na ścianie 4 (północnej, krótszej).
  await expect(page.getByTestId('sciana-4').getByTestId('otwor-drzwi-1')).toBeVisible();
  await expect(
    page.getByTestId('otwor-drzwi-1').getByLabel('drzwi-1: od lewego narożnika (z zewnątrz)'),
  ).toHaveValue('1,70 m');
  await expect(panel(page).getByLabel('Typ dachu')).toHaveValue('flat');
  await expect(panel(page).getByRole('option', { name: 'dwuspadowy' })).toBeDisabled();
  await expect(panel(page).getByRole('option', { name: 'czterospadowy' })).toBeDisabled();
  await expect(panel(page)).toContainText('tylko dla obrysu prostokątnego');
  await expect(panel(page).getByLabel('Wycięcie: szerokość', { exact: true })).toHaveValue(
    '3,30 m',
  );
  // Pola „Szerokość”/„Głębokość” (resize) zastąpione polami „L”.
  await expect(panel(page).getByLabel('Szerokość', { exact: true })).toHaveCount(0);

  const plik = await zapisz(page);
  const obiekt = (plik.objects as { id: string; outline?: number[][]; size: number[] }[]).find(
    (o) => o.id === 'dom-1',
  );
  expect(obiekt?.outline).toEqual([
    [0, 0],
    [10000, 0],
    [10000, 6700],
    [6700, 6700],
    [6700, 10000],
    [0, 10000],
  ]);
  expect(obiekt?.size).toEqual([10000, 10000]);

  // Jedno cofnij przywraca prostokąt razem z dachem dwuspadowym i drzwiami na ścianie 2.
  await cofnij(page).click();
  await expect(radio(page, 'prostokąt')).toBeChecked();
  await expect(page.getByTestId('sciana-4')).toHaveCount(0);
  await expect(page.getByTestId('sciana-2').getByTestId('otwor-drzwi-1')).toBeVisible();
  await expect(panel(page).getByLabel('Typ dachu')).toHaveValue('gable');
  expect(await wierzcholkiRzutu(page)).toBe(4);
});

test('L → prostokąt z oknem na ścianie wycięcia: lista usuwanych otworów, zgoda, jedno cofnij', async ({
  page,
}) => {
  await radio(page, '„L”').click();
  await potwierdzenie(page).getByRole('button', { name: 'Zmień kształt' }).click();
  // Ściana 3 „L” (od (6700; 6700) do (6700; 10000)) nie istnieje w prostokącie.
  await page
    .getByTestId('sciana-3')
    .getByRole('button', { name: /^Dodaj okno/ })
    .click();
  await expect(page.getByTestId('sciana-3').getByTestId('otwor-okno-1')).toBeVisible();

  await radio(page, 'prostokąt').click();
  await expect(potwierdzenie(page)).toBeVisible();
  await expect(potwierdzenie(page)).toContainText('okno „okno-1”');
  await expect(potwierdzenie(page)).not.toContainText('drzwi');
  await potwierdzenie(page).getByRole('button', { name: 'Anuluj' }).click();
  await expect(potwierdzenie(page)).toHaveCount(0);
  await expect(radio(page, '„L”')).toBeChecked();
  await expect(page.getByTestId('otwor-okno-1')).toBeVisible();
  expect(await wierzcholkiRzutu(page)).toBe(6);

  await radio(page, 'prostokąt').click();
  await potwierdzenie(page).getByRole('button', { name: 'Zmień kształt' }).click();
  await expect(potwierdzenie(page)).toHaveCount(0);
  await expect(radio(page, 'prostokąt')).toBeChecked();
  await expect(page.getByTestId('otwor-okno-1')).toHaveCount(0);
  await expect(page.getByTestId('sciana-2').getByTestId('otwor-drzwi-1')).toBeVisible();
  expect(await wierzcholkiRzutu(page)).toBe(4);

  await cofnij(page).click();
  await expect(radio(page, '„L”')).toBeChecked();
  await expect(page.getByTestId('sciana-3').getByTestId('otwor-okno-1')).toBeVisible();
  await expect(page.getByTestId('sciana-4').getByTestId('otwor-drzwi-1')).toBeVisible();
  expect(await wierzcholkiRzutu(page)).toBe(6);
});

test('L → prostokąt: ściany wracają do czterech, drzwi wracają na ścianę 2 bez pytania', async ({
  page,
}) => {
  await radio(page, '„L”').click();
  await potwierdzenie(page).getByRole('button', { name: 'Zmień kształt' }).click();
  await expect(page.getByTestId('sciana-5')).toBeVisible();
  await radio(page, 'prostokąt').click(); // drzwi na ścianie 4 wracają na ścianę 2 — bez pytania
  await expect(potwierdzenie(page)).toHaveCount(0);
  await expect(radio(page, 'prostokąt')).toBeChecked();
  await expect(page.getByTestId('sciana-4')).toHaveCount(0);
  await expect(page.getByTestId('sciana-2').getByTestId('otwor-drzwi-1')).toBeVisible();
  expect(await wierzcholkiRzutu(page)).toBe(4);
  await expect(panel(page).getByLabel('Typ dachu')).toHaveValue('flat');
  await expect(panel(page).getByRole('option', { name: 'dwuspadowy' })).toBeEnabled();
});

test('komunikaty walidacji pól „L”: plik bez zmian', async ({ page }) => {
  await radio(page, '„L”').click();
  await potwierdzenie(page).getByRole('button', { name: 'Zmień kształt' }).click();
  const pole = (nazwa: string) => panel(page).getByLabel(nazwa, { exact: true });
  const historia = async () => ((await zapisz(page)).history as unknown[]).length;
  const przed = await historia();

  await wpisz(page, 'Wycięcie: szerokość', '10'); // równe szerokości obrysu
  await expect(pole('Wycięcie: szerokość')).toHaveAccessibleDescription(
    /Wycięcie musi być mniejsze niż obrys/,
  );
  await wpisz(page, 'Wycięcie: głębokość', '12');
  await expect(pole('Wycięcie: głębokość')).toHaveAccessibleDescription(
    /Wycięcie musi być mniejsze niż obrys/,
  );
  await wpisz(page, 'Obrys: szerokość', '3'); // węższy niż wycięcie 3,30 m
  await expect(pole('Obrys: szerokość')).toHaveAccessibleDescription(
    /Wycięcie musi być mniejsze niż obrys/,
  );
  expect(await historia()).toBe(przed);

  // Wycięcie 8 m zostawia ścianie północnej 2 m — drzwi się nie mieszczą (odrzuca walidacja).
  await wpisz(page, 'Wycięcie: szerokość', '8');
  await expect(pole('Wycięcie: szerokość')).toHaveAttribute('aria-invalid', 'true');
  await expect(potwierdzenie(page)).toHaveCount(0);
  expect(await historia()).toBe(przed);

  // Poprawna zmiana wymiarów „L” (ta sama liczba boków) działa bez pytań.
  await wpisz(page, 'Obrys: szerokość', '12');
  await expect(potwierdzenie(page)).toHaveCount(0);
  await expect(pole('Obrys: szerokość')).toHaveValue('12,00 m');
  expect(await historia()).toBe(przed + 1);
});

test('obrys z pliku, który nie jest prostokątem ani „L”: wierzchołki do odczytu i „Zamień na prostokąt”', async ({
  page,
}) => {
  const projekt = await zapisz(page);
  const obiekty = projekt.objects as Record<string, unknown>[];
  const d = obiekty.find((o) => o.id === 'dom-1');
  if (!d) throw new Error('brak domu');
  d.outline = [
    [0, 0],
    [10000, 0],
    [10000, 10000],
    [0, 5000],
  ];
  d.roof = { type: 'flat', pitch: 0, overhang: 500, windows: [] };
  d.walls = [];
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'skos.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(projekt)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();

  await expect(panel(page).getByTestId('obrys-inny')).toBeVisible();
  await expect(panel(page).getByRole('list', { name: 'Wierzchołki obrysu' })).toBeVisible();
  await expect(panel(page).getByRole('listitem').filter({ hasText: /^3: / })).toHaveCount(1);
  await expect(radio(page, 'prostokąt')).not.toBeChecked();
  await expect(radio(page, '„L”')).not.toBeChecked();
  await expect(panel(page).getByLabel('Szerokość', { exact: true })).toHaveCount(0);
  await expect(panel(page).getByRole('option', { name: 'dwuspadowy' })).toBeDisabled();
  expect(await wierzcholkiRzutu(page)).toBe(4);

  await panel(page).getByRole('button', { name: 'Zamień na prostokąt' }).click();
  await expect(panel(page).getByTestId('obrys-inny')).toHaveCount(0);
  await expect(radio(page, 'prostokąt')).toBeChecked();
  await expect(panel(page).getByLabel('Szerokość', { exact: true })).toHaveValue('10,00 m');
  await expect(panel(page).getByRole('option', { name: 'dwuspadowy' })).toBeEnabled();

  await cofnij(page).click();
  await expect(panel(page).getByTestId('obrys-inny')).toBeVisible();
});
