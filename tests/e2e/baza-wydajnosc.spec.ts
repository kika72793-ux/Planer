import { devices, expect, test } from '@playwright/test';

/*
 * E20-00b (ADR-048) — POMIAR BAZOWY wydajności na telefonie (wejście dla E20-05, gdzie progi =
 * pomiar bazowy + 20 %). Profil Pixel 7, CPU ×4 (`Emulation.setCPUThrottlingRate`), sieć 9 Mb/s /
 * 170 ms (`Network.emulateNetworkConditions`), mediana z 3 przebiegów, każdy w świeżym kontekście
 * (bez cache i bez SW). Mierzy: czas do interaktywnego rzutu zimny (bez SW) i z SW (ponowne
 * wejście po aktywacji), czas pierwszej klatki 3D od kliknięcia „3D”, stertę JS po otwarciu 3D.
 * Liczby trafiają do załącznika `baza-wydajnosc.json` i adnotacji (do dziennika). Asercje to tylko
 * zdrowy rozsądek (wartości skończone, > 0) — progów jeszcze nie ma; ustali je E20-05.
 * Plik biegnie w projekcie `telefon-wydajnosc` (serialnie, po innych), nie w `desktop`/`telefon`.
 */

const PRZEBIEGI = 3;
const mediana = (w: number[]) => [...w].sort((a, b) => a - b)[Math.floor(w.length / 2)] ?? NaN;

// Chwila pojawienia się rzutu zapisana przez stronę (pierwsza klatka z `[data-testid=dzialka]`),
// bez opóźnienia odpytywania `toBeVisible` (100/250/500 ms) — E20-05, opis w dzienniku.
const zapiszChwileRzutu = () => {
  const w = window as never as { __rzutMs?: number };
  const sprawdz = () => {
    if (w.__rzutMs === undefined && document.querySelector('[data-testid="dzialka"]')) {
      requestAnimationFrame(() => (w.__rzutMs ??= performance.now()));
      return;
    }
    if (w.__rzutMs === undefined) requestAnimationFrame(sprawdz);
  };
  requestAnimationFrame(sprawdz);
};

test.describe.configure({ timeout: 300_000 });

test('pomiar bazowy: rzut zimny i z SW, pierwsza klatka 3D, sterta JS po 3D (CPU ×4, 9 Mb/s, 170 ms)', async ({
  browser,
  isMobile,
  browserName,
}, testInfo) => {
  test.skip(!isMobile || browserName !== 'chromium', 'pomiar bazowy telefonu (Chromium, Pixel 7)');
  const baseURL = String(testInfo.project.use.baseURL);
  const zimny: number[] = [];
  const zSw: number[] = [];
  const klatka3d: number[] = [];
  const sterta: number[] = [];

  for (let i = 0; i < PRZEBIEGI; i++) {
    // Telefon: Pixel 7; tablet (E20-05): Galaxy Tab S4 — osobny pomiar bazowy tabletu.
    const urzadzenie = testInfo.project.name.startsWith('tablet') ? 'Galaxy Tab S4' : 'Pixel 7';
    const context = await browser.newContext({ ...devices[urzadzenie], baseURL });
    try {
      // W buildzie e2e SW rejestruje się tylko po `planer-sw=1` (jak w `offline.spec.ts`).
      await context.addInitScript(zapiszChwileRzutu);
      await context.addInitScript(() => localStorage.setItem('planer-sw', '1'));
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 170,
        downloadThroughput: (9 * 1_000_000) / 8,
        uploadThroughput: (9 * 1_000_000) / 8,
      });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

      // Czas od początku nawigacji do widocznego rzutu (zegar strony: `performance.now()`).
      const doRzutu = async () => {
        await expect(page.getByTestId('dzialka')).toBeVisible({ timeout: 60_000 });
        const t = await page.waitForFunction(
          () => (window as never as { __rzutMs?: number }).__rzutMs,
        );
        return Number(await t.jsonValue());
      };
      await page.goto('/');
      zimny.push(await doRzutu());

      await page.evaluate(() => navigator.serviceWorker.ready);
      // Reload po aktywacji SW: strona obsługiwana przez SW (zasoby z cache SW, nie z sieci).
      await expect
        .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
          timeout: 60_000,
        })
        .toBe(true);
      await page.reload();
      zSw.push(await doRzutu());

      const t0 = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: '3D', exact: true }).click();
      await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 60_000 });
      await page.waitForFunction(
        () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
        undefined,
        { timeout: 120_000 },
      );
      klatka3d.push((await page.evaluate(() => performance.now())) - t0);

      await cdp.send('HeapProfiler.enable');
      await cdp.send('HeapProfiler.collectGarbage');
      await cdp.send('Performance.enable');
      const { metrics } = await cdp.send('Performance.getMetrics');
      const bajty = metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? NaN;
      sterta.push(bajty / 1_048_576);
    } finally {
      await context.close();
    }
  }

  const wynik = {
    profil: testInfo.project.name,
    cpuThrottlingRate: 4,
    siec: '9 Mb/s, 170 ms',
    przebiegi: PRZEBIEGI,
    rzutZimnyMs: { mediana: mediana(zimny), probki: zimny },
    rzutZSwMs: { mediana: mediana(zSw), probki: zSw },
    pierwszaKlatka3dMs: { mediana: mediana(klatka3d), probki: klatka3d },
    stertaJsPo3dMB: { mediana: mediana(sterta), probki: sterta },
  };
  await testInfo.attach('baza-wydajnosc.json', {
    body: JSON.stringify(wynik, null, 2),
    contentType: 'application/json',
  });
  const zaokr = (x: number) => Math.round(x * 10) / 10;
  const opis =
    `rzut zimny ${zaokr(wynik.rzutZimnyMs.mediana)} ms, rzut z SW ${zaokr(wynik.rzutZSwMs.mediana)} ms, ` +
    `pierwsza klatka 3D ${zaokr(wynik.pierwszaKlatka3dMs.mediana)} ms, sterta JS po 3D ${zaokr(wynik.stertaJsPo3dMB.mediana)} MB`;
  testInfo.annotations.push({ type: 'pomiar-bazowy', description: opis });
  console.warn(`BAZA|${JSON.stringify(wynik)}`);

  for (const m of [
    wynik.rzutZimnyMs,
    wynik.rzutZSwMs,
    wynik.pierwszaKlatka3dMs,
    wynik.stertaJsPo3dMB,
  ]) {
    expect(Number.isFinite(m.mediana) && m.mediana > 0).toBe(true);
  }
});
