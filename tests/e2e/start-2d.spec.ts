import { expect, test } from '@playwright/test';

/*
 * E15-06 — odchudzenie startu 2D: budżet JS startowego (≤ 490 kB; test w `scena3d.spec.ts` pilnuje
 * twardego progu 520 kB) i pomiar czasu startu jako załącznik raportu (mediana z kilku wczytań).
 */

const PROBY = 5;

test('start 2D: JS startowy ≤ 490 kB; czas pierwszego rysunku rzutu (załącznik)', async ({
  browser,
}, testInfo) => {
  const pomiary: { fcp: number; rzut: number; js: number }[] = [];
  for (let i = 0; i < PROBY; i++) {
    // Czysty kontekst: bez pamięci podręcznej i bez autozapisu z poprzedniej próby.
    const kontekst = await browser.newContext(testInfo.project.use);
    const page = await kontekst.newPage();
    const t0 = Date.now();
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    const rzut = Date.now() - t0;
    await page.waitForLoadState('networkidle');
    const dane = await page.evaluate(() => ({
      fcp:
        performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint')
          ?.startTime ?? 0,
      js: performance
        .getEntriesByType('resource')
        .filter((e) => /\.js(\?|$)/.test(e.name))
        .reduce((s, e) => s + (e as PerformanceResourceTiming).decodedBodySize, 0),
    }));
    pomiary.push({ fcp: Math.round(dane.fcp), rzut, js: dane.js });
    await kontekst.close();
  }
  const mediana = (k: 'fcp' | 'rzut' | 'js') =>
    [...pomiary].map((p) => p[k]).sort((a, b) => a - b)[Math.floor(PROBY / 2)] ?? 0;
  await testInfo.attach('start-2d.json', {
    body: JSON.stringify(
      { pomiary, mediana: { fcp: mediana('fcp'), rzut: mediana('rzut'), js: mediana('js') } },
      null,
      2,
    ),
    contentType: 'application/json',
  });
  expect(mediana('js'), `JS startowy: ${mediana('js')} B`).toBeLessThanOrEqual(490_000);
  expect(mediana('rzut')).toBeLessThan(5000);
});
