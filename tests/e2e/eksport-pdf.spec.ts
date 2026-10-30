import { readFileSync, statSync } from 'node:fs';
import { expect, test } from '@playwright/test';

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
