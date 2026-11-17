import { devices, expect, test } from '@playwright/test';
import { sesjaDotyku, srodekElementu, szczypnij } from './dotyk';

/*
 * E20-05 (ADR-048) — progi wydajności na telefonie i tablecie. Warunki jak w pomiarze bazowym
 * (`baza-wydajnosc.spec.ts`): CPU ×4, sieć 9 Mb/s / 170 ms, mediana z 5 przebiegów, każdy w świeżym
 * kontekście. Progi = pomiar bazowy + 20 % (stałe niżej, nie luzować; poprawa kodu, nie progów).
 * Dodatkowo: start z SW ≤ start zimny oraz najdłuższe zadanie głównego wątku podczas szczypania
 * rzutu (Long Tasks) w p95 ≤ 50 ms. Wyniki: załącznik `mobilne-wydajnosc.json` i adnotacja.
 * Biegnie w `telefon-wydajnosc` (Pixel 7) i `tablet-wydajnosc` (Galaxy Tab S4).
 */

interface Progi {
  rzutZimnyMs: number;
  rzutZSwMs: number;
  pierwszaKlatka3dMs: number;
  stertaJsPo3dMB: number;
}

const WZROST = 1.2;
const zProgiem = (b: Progi): Progi => ({
  rzutZimnyMs: Math.round(b.rzutZimnyMs * WZROST),
  rzutZSwMs: Math.round(b.rzutZSwMs * WZROST),
  pierwszaKlatka3dMs: Math.round(b.pierwszaKlatka3dMs * WZROST),
  stertaJsPo3dMB: Math.round(b.stertaJsPo3dMB * WZROST * 10) / 10,
});

// Bazy: kod sprzed etapu 20 (commit 678bd78) zmierzony `baza-wydajnosc.spec.ts` tą samą metodą co niżej
// (chwila rzutu zapisana przez stronę), 5 serii × 3 = 15 próbek, mediana; 2026-11-17 (E20-06, dziennik).
// Wcześniejsza baza telefonu (E20-00b: 2700 / 650 / 5400 ms) pochodziła z jednej serii starą metodą.
const BAZA_TELEFON: Progi = {
  rzutZimnyMs: 2731,
  rzutZSwMs: 757,
  pierwszaKlatka3dMs: 5835,
  stertaJsPo3dMB: 14.6,
};
const BAZA_TABLET: Progi = {
  rzutZimnyMs: 2701,
  rzutZSwMs: 753,
  pierwszaKlatka3dMs: 5758,
  stertaJsPo3dMB: 14.6,
};
const PROG_DLUGIE_ZADANIE_MS = 50; // p95 najdłuższego zadania na gest szczypania

const PRZEBIEGI = 5; // rozrzut startu z SW ±150 ms — mediana z 3 nie odróżniała zmian od szumu
const SZCZYPNIEC_NA_PRZEBIEG = 5;
const mediana = (w: number[]) => [...w].sort((a, b) => a - b)[Math.floor(w.length / 2)] ?? NaN;
const percentyl95 = (w: number[]) => {
  const s = [...w].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)] ?? NaN;
};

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

test.describe.configure({ timeout: 600_000 });

test('wydajność mobilna: progi bazowe + 20 %, SW ≤ zimny, szczypanie rzutu ≤ 50 ms (CPU ×4, 9 Mb/s, 170 ms)', async ({
  browser,
  isMobile,
  browserName,
}, testInfo) => {
  test.skip(!isMobile || browserName !== 'chromium', 'pomiar telefonu i tabletu (Chromium)');
  const tablet = testInfo.project.name.startsWith('tablet');
  const progi = zProgiem(tablet ? BAZA_TABLET : BAZA_TELEFON);
  const baseURL = String(testInfo.project.use.baseURL);
  const zimny: number[] = [];
  const zSw: number[] = [];
  const klatka3d: number[] = [];
  const sterta: number[] = [];
  const dlugie: number[] = [];

  for (let i = 0; i < PRZEBIEGI; i++) {
    const context = await browser.newContext({
      ...devices[tablet ? 'Galaxy Tab S4' : 'Pixel 7'],
      baseURL,
    });
    try {
      await context.addInitScript(zapiszChwileRzutu);
      await context.addInitScript(() => {
        localStorage.setItem('planer-sw', '1');
        const w = window as never as { __dlugie: { start: number; czas: number }[] };
        w.__dlugie = [];
        new PerformanceObserver((lista) => {
          for (const e of lista.getEntries())
            w.__dlugie.push({ start: e.startTime, czas: e.duration });
        }).observe({ type: 'longtask', buffered: true });
      });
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
      await expect
        .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
          timeout: 60_000,
        })
        .toBe(true);
      await page.reload();
      zSw.push(await doRzutu());

      // Szczypanie rzutu: najdłuższe zadanie w oknie każdego gestu (0, gdy brak zadań > 50 ms).
      await page.waitForTimeout(1000);
      const dotyk = await sesjaDotyku(page);
      const srodek = await srodekElementu(page.getByTestId('dzialka'));
      for (let g = 0; g < SZCZYPNIEC_NA_PRZEBIEG; g++) {
        const od = await page.evaluate(() => performance.now());
        await szczypnij(dotyk, srodek, g % 2 === 0 ? 1.6 : 0.6);
        await page.waitForTimeout(300);
        const doT = await page.evaluate(() => performance.now());
        const zadania = await page.evaluate(
          ([a, b]) =>
            (window as never as { __dlugie: { start: number; czas: number }[] }).__dlugie
              .filter((z) => z.start + z.czas >= (a ?? 0) && z.start <= (b ?? 0))
              .map((z) => z.czas),
          [od, doT],
        );
        dlugie.push(Math.max(0, ...zadania));
      }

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
      sterta.push((metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? NaN) / 1_048_576);
    } finally {
      await context.close();
    }
  }

  const zm = {
    rzutZimnyMs: mediana(zimny),
    rzutZSwMs: mediana(zSw),
    pierwszaKlatka3dMs: mediana(klatka3d),
    stertaJsPo3dMB: mediana(sterta),
  };
  const dlugieP95 = percentyl95(dlugie);
  await testInfo.attach('mobilne-wydajnosc.json', {
    body: JSON.stringify(
      {
        profil: testInfo.project.name,
        progi,
        zmierzone: zm,
        dlugieZadanieP95Ms: dlugieP95,
        probki: { zimny, zSw, klatka3d, sterta, dlugie },
      },
      null,
      2,
    ),
    contentType: 'application/json',
  });
  const zaokr = (x: number) => Math.round(x * 10) / 10;
  testInfo.annotations.push({
    type: 'pomiar-mobilny',
    description: `zimny ${zaokr(zm.rzutZimnyMs)}/${progi.rzutZimnyMs} ms, SW ${zaokr(zm.rzutZSwMs)}/${progi.rzutZSwMs} ms, 3D ${zaokr(zm.pierwszaKlatka3dMs)}/${progi.pierwszaKlatka3dMs} ms, sterta ${zaokr(zm.stertaJsPo3dMB)}/${progi.stertaJsPo3dMB} MB, zadanie p95 ${zaokr(dlugieP95)}/${PROG_DLUGIE_ZADANIE_MS} ms`,
  });
  console.warn(
    `MOBILNE|${testInfo.project.name}|${JSON.stringify({ progi, zm, dlugieP95, dlugie })}`,
  );

  expect.soft(zm.rzutZimnyMs, 'rzut zimny (ms)').toBeLessThanOrEqual(progi.rzutZimnyMs);
  expect.soft(zm.rzutZSwMs, 'rzut z SW (ms)').toBeLessThanOrEqual(progi.rzutZSwMs);
  expect.soft(zm.rzutZSwMs, 'start z SW ≤ zimny').toBeLessThanOrEqual(zm.rzutZimnyMs);
  expect
    .soft(zm.pierwszaKlatka3dMs, 'pierwsza klatka 3D (ms)')
    .toBeLessThanOrEqual(progi.pierwszaKlatka3dMs);
  expect.soft(zm.stertaJsPo3dMB, 'sterta JS po 3D (MB)').toBeLessThanOrEqual(progi.stertaJsPo3dMB);
  expect
    .soft(dlugieP95, 'najdłuższe zadanie przy szczypaniu, p95 (ms)')
    .toBeLessThanOrEqual(PROG_DLUGIE_ZADANIE_MS);
});
