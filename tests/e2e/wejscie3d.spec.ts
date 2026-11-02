import { expect, test, type Browser, type TestInfo } from '@playwright/test';

/*
 * E9-12 — czas wejścia w 3D. Mierzy czas od kliknięcia „3D” do (a) widocznego `scena-3d` i
 * (b) pierwszej klatki w `window.__scena.klatki` — tak, jak widzi je test Playwrighta (sondowanie
 * z zewnątrz też czeka na wolny wątek strony, więc długie zadania po zamontowaniu sceny opóźniają
 * „widoczną scenę”). Dodatkowo: moment pojawienia się węzła w DOM (MutationObserver), znaczniki
 * `scena3d:*` i koniec pobierania kawałków JS. Każdy pomiar w nowym kontekście (zimna pamięć
 * podręczna modułów). Raport w załączniku (`wejscie-3d.json`); asercja luźna — rzetelne liczby
 * wymagają `--workers=1`, bo równoległe testy konkurują o procesor (SwiftShader).
 */

const POWTORZENIA = 3;
/** Luźna granica (ms): chroni przed zawieszeniem, nie przed spowolnieniem. */
const GRANICA_MS = 30_000;

interface Pomiar {
  /** `expect(scena-3d).toBeVisible()` — jak w testach (czeka na wolny wątek strony). */
  scenaWidocznaMs: number;
  /** `waitForFunction(__scena.klatki.length)` — pierwsza narysowana klatka. */
  pierwszaKlatkaMs: number;
  /** Węzeł `scena-3d` pojawił się w DOM (MutationObserver, bez czekania na wolny wątek). */
  scenaWDomMs: number | null;
  /** Znaczniki `scena3d:*` (ms od kliknięcia), jeśli aplikacja je ustawia. */
  znaczniki: Record<string, number>;
  /** Koniec pobierania kawałków JS (ms od kliknięcia). */
  kawalki: Record<string, number>;
}

interface StanStrony {
  poczatek: number;
  scenaWDomMs: number | null;
}

const mediana = (liczby: number[]) => {
  const posortowane = [...liczby].sort((a, b) => a - b);
  return posortowane[Math.floor(posortowane.length / 2)] ?? 0;
};

async function zmierz(browser: Browser, info: TestInfo): Promise<Pomiar> {
  const uzycie = info.project.use;
  const kontekst = await browser.newContext({
    baseURL: uzycie.baseURL,
    viewport: uzycie.viewport,
    userAgent: uzycie.userAgent,
    deviceScaleFactor: uzycie.deviceScaleFactor,
    isMobile: uzycie.isMobile,
    hasTouch: uzycie.hasTouch,
  });
  try {
    const page = await kontekst.newPage();
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.waitForLoadState('networkidle');
    // Po 2 s od startu aplikacja doczytuje sekcje panelu (`useGotowe`) — czekamy, by nie mierzyć tego razem.
    await page.waitForTimeout(2500);
    await page.waitForLoadState('networkidle');

    // Kliknięcie w stronie; wynik = chwila kliknięcia na zegarze systemowym (wspólnym z Node).
    const klik = await page.evaluate(() => {
      const przycisk = [...document.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === '3D',
      );
      if (!przycisk) throw new Error('brak przycisku 3D');
      const stan: StanStrony = { poczatek: performance.now(), scenaWDomMs: null };
      (window as never as { __wejscie: StanStrony }).__wejscie = stan;
      const obserwator = new MutationObserver(() => {
        if (document.querySelector('[data-testid="scena-3d"]')) {
          stan.scenaWDomMs = performance.now() - stan.poczatek;
          obserwator.disconnect();
        }
      });
      obserwator.observe(document.body, { childList: true, subtree: true });
      przycisk.click();
      return performance.timeOrigin + stan.poczatek;
    });

    await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 60_000 });
    const scenaWidocznaMs = Date.now() - klik;
    await page.waitForFunction(
      () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
      undefined,
      { timeout: 60_000 },
    );
    const pierwszaKlatkaMs = Date.now() - klik;

    const strona = await page.evaluate(() => {
      const stan = (window as never as { __wejscie: StanStrony }).__wejscie;
      const znaczniki: Record<string, number> = {};
      for (const z of performance.getEntriesByType('mark')) {
        if (z.name.startsWith('scena3d:')) znaczniki[z.name] = z.startTime - stan.poczatek;
      }
      const kawalki: Record<string, number> = {};
      for (const z of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
        if (/\.js(\?|$)/.test(z.name) && z.responseEnd > stan.poczatek) {
          kawalki[z.name.replace(/^.*\/assets\//, '')] = z.responseEnd - stan.poczatek;
        }
      }
      return { scenaWDomMs: stan.scenaWDomMs, znaczniki, kawalki };
    });
    return { scenaWidocznaMs, pierwszaKlatkaMs, ...strona };
  } finally {
    await kontekst.close();
  }
}

test('wejście w 3D: czas do widocznej sceny i do pierwszej klatki', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const pomiary: Pomiar[] = [];
  for (let i = 0; i < POWTORZENIA; i++) pomiary.push(await zmierz(browser, info));
  const raport = {
    projekt: info.project.name,
    scenaWidocznaMs: pomiary.map((p) => Math.round(p.scenaWidocznaMs)),
    pierwszaKlatkaMs: pomiary.map((p) => Math.round(p.pierwszaKlatkaMs)),
    medianaScenaWidocznaMs: Math.round(mediana(pomiary.map((p) => p.scenaWidocznaMs))),
    medianaPierwszaKlatkaMs: Math.round(mediana(pomiary.map((p) => p.pierwszaKlatkaMs))),
    pomiary,
  };
  await info.attach('wejscie-3d.json', {
    body: JSON.stringify(raport, null, 2),
    contentType: 'application/json',
  });
  process.stdout.write(
    `[wejscie3d] ${info.project.name}: scena widoczna ${raport.scenaWidocznaMs.join('/')} ms (mediana ${raport.medianaScenaWidocznaMs}), ` +
      `pierwsza klatka ${raport.pierwszaKlatkaMs.join('/')} ms (mediana ${raport.medianaPierwszaKlatkaMs})\n`,
  );
  for (const p of pomiary) {
    expect(p.scenaWidocznaMs).toBeLessThan(GRANICA_MS);
    expect(p.pierwszaKlatkaMs).toBeLessThan(GRANICA_MS);
    // Scena nigdy nie może pojawić się po pierwszej klatce.
    expect(p.scenaWidocznaMs).toBeLessThanOrEqual(p.pierwszaKlatkaMs);
  }
});

/**
 * Wstępne doczytanie (E9-12): najechanie albo fokus na przycisku „3D” pobiera kawałek sceny przed
 * kliknięciem, ale nie przy starcie (budżet JS startowego 2D, `scena3d.spec.ts`).
 */
for (const sposob of ['najechanie', 'fokus'] as const) {
  test(`wstępne doczytanie: ${sposob} na „3D” pobiera scenę przed kliknięciem`, async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.waitForLoadState('networkidle');
    const kawalki = () =>
      page.evaluate(
        () => performance.getEntriesByType('resource').filter((e) => /Scena3D/.test(e.name)).length,
      );
    expect(await kawalki(), 'przed najechaniem scena nie jest pobrana').toBe(0);

    const przycisk = page.getByRole('button', { name: '3D', exact: true });
    if (sposob === 'najechanie') await przycisk.hover();
    else await przycisk.focus();
    await expect.poll(kawalki, { message: 'kawałek sceny nie został pobrany' }).toBeGreaterThan(0);
    await expect(page.getByTestId('scena-3d'), 'scena nie jest jeszcze zamontowana').toHaveCount(0);

    await przycisk.click();
    await expect(page.getByTestId('scena-3d')).toBeVisible();
    // Kawałek jest pobrany raz (kliknięcie nie pobiera go drugi raz).
    expect(await kawalki()).toBe(1);
  });
}
