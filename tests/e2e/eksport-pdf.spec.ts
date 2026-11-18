import { readFileSync, statSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { tekstStronPdf } from './tekstPdf';

/** Eksport PDF w skali (E5-01): pobranie pliku i budżet JS startowego. */
test('Eksport PDF pobiera plik PDF; moduł PDF ładuje się dopiero po kliknięciu', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Pobieranie sprawdzamy na desktopie.');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.waitForLoadState('networkidle');

  const rozmiary = () =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((e) => /\.js(\?|$)/.test(e.name))
        .map((e) => ({ nazwa: e.name, rozmiar: (e as PerformanceResourceTiming).decodedBodySize })),
    );
  const start = await rozmiary();
  expect(start.filter((z) => /EksportPdf/.test(z.nazwa))).toEqual([]);
  const suma = start.reduce((s, z) => s + z.rozmiar, 0);
  expect(suma, `JS startowy: ${suma} B`).toBeLessThanOrEqual(520_000);

  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel).toBeVisible();
  // Demo (20,8 × 48,1 m) mieści się w 1:200 na A3; 1:100 na A4 — komunikat.
  await expect(panel.getByLabel('Skala')).toHaveValue('200');
  await expect(panel.getByLabel('Arkusz')).toHaveValue('A3');
  await panel.getByLabel('Skala').selectOption('100');
  await panel.getByLabel('Arkusz').selectOption('A4');
  await expect(panel.getByRole('alert')).toContainText('nie mieści się');
  await expect(panel.getByRole('button', { name: 'Pobierz PDF' })).toBeDisabled();
  await panel.getByLabel('Skala').selectOption('200');
  await panel.getByLabel('Arkusz').selectOption('A3');

  const pobranie = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Pobierz PDF' }).click();
  const plik = await pobranie;
  expect(plik.suggestedFilename()).toBe('dzialka-projekt-1-200.pdf');
  const sciezka = await plik.path();
  expect(statSync(sciezka).size).toBeGreaterThan(5000);
  expect(readFileSync(sciezka).subarray(0, 5).toString()).toBe('%PDF-');
  await expect(panel.getByRole('status')).toContainText('Zapisano dzialka-projekt-1-200.pdf');
});

/** E13-02d: rzuty kondygnacji — liczba stron PDF zależy od wyboru (wszystkie / aktywna / brak). */
async function stronyPdf(page: Page, rzuty: string): Promise<number> {
  const panel = page.getByTestId('panel-eksportu-pdf');
  await panel.getByLabel('Rzuty kondygnacji').selectOption(rzuty);
  const pobranie = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Pobierz PDF' }).click();
  const dok = await PDFDocument.load(readFileSync(await (await pobranie).path()));
  return dok.getPageCount();
}

test('Eksport PDF: rzuty kondygnacji domu piętrowego (wszystkie, aktywna, brak)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'kondygnacje.planer.json',
    mimeType: 'application/json',
    buffer: readFileSync(new URL('../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page
    .getByTestId('przelacznik-kondygnacji')
    .getByRole('button', { name: 'Piętro', exact: true })
    .click();

  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel).toBeVisible();
  await panel.getByLabel('Dołącz raport zgodności').uncheck();
  // Rzut działki + 3 kondygnacje (piwnica, parter, piętro); aktywna — jedna; brak — sam rzut działki.
  expect(await stronyPdf(page, 'wszystkie')).toBe(4);
  expect(await stronyPdf(page, 'aktywna')).toBe(2);
  expect(await stronyPdf(page, 'brak')).toBe(1);
});

test('Eksport PDF: dom bez kondygnacji nie ma wyboru rzutów kondygnacji', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  await expect(page.getByTestId('panel-eksportu-pdf')).toBeVisible();
  await expect(page.getByLabel('Rzuty kondygnacji')).toHaveCount(0);
});

test('Eksport PDF: opcja „Meble na rzutach” tylko w projekcie z meblami, domyślnie włączona', async ({
  page,
}) => {
  const wczytaj = async (plik: string) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: plik,
      mimeType: 'application/json',
      buffer: readFileSync(new URL(`../wzorcowe/${plik}`, import.meta.url)),
    });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
    await page.getByRole('button', { name: 'Eksport PDF' }).click();
    await expect(page.getByTestId('panel-eksportu-pdf')).toBeVisible();
  };
  await wczytaj('dom-3-kondygnacje.planer.json');
  await expect(page.getByLabel('Meble na rzutach')).toHaveCount(0);

  await wczytaj('meble-kolizje.planer.json');
  const opcja = page.getByLabel('Meble na rzutach');
  await expect(opcja).toBeChecked();
  const panel = page.getByTestId('panel-eksportu-pdf');
  await panel.getByLabel('Dołącz raport zgodności').uncheck();
  // Rzut działki + 2 kondygnacje (parter, piętro), z meblami i bez.
  for (const wlaczone of [true, false]) {
    await opcja.setChecked(wlaczone);
    const pobranie = page.waitForEvent('download');
    await panel.getByRole('button', { name: 'Pobierz PDF' }).click();
    const dok = await PDFDocument.load(readFileSync(await (await pobranie).path()));
    expect(dok.getPageCount()).toBe(3);
  }
});

/** E23-09a: tabliczka na każdym arkuszu, łańcuchy wymiarów i tabela stolarki na rzutach kondygnacji. */
test('Eksport PDF: tabliczka „Arkusz n z m” na każdej stronie, wymiary i stolarka na rzutach', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Pobieranie sprawdzamy na desktopie.');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'pietrowy.planer.json',
    mimeType: 'application/json',
    buffer: readFileSync(
      new URL('../wzorcowe/dom-pietrowy-pokoje-schody.planer.json', import.meta.url),
    ),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel).toBeVisible();
  await panel.getByLabel('Dołącz raport zgodności').uncheck();
  const pobranie = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Pobierz PDF' }).click();
  const strony = await tekstStronPdf(readFileSync(await (await pobranie).path()));
  // Rzut działki + parter + piętro.
  expect(strony).toHaveLength(3);
  strony.forEach((t, i) => {
    expect(t, `strona ${i + 1}`).toContain(`Arkusz ${i + 1} z 3`);
    expect(t, `strona ${i + 1}`).toContain('Działka: bez numeru ewidencyjnego');
    expect(t, `strona ${i + 1}`).not.toContain('Działka: —');
  });
  // Parter: wymiary całkowite ścian zewnętrznych (10,00 m i 8,00 m), łańcuch (4,50 m), oznaczenia i tabela.
  for (const x of ['10,00 m', '8,00 m', '4,50 m', 'D1', 'O4', 'Szer. × wys.', '1,00 × 2,10 m']) {
    expect(strony[1], x).toContain(x);
  }
  expect(strony[2]).toContain('O9');
});
