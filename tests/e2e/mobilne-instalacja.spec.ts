import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka, otworzMenu } from './naglowek';

/*
 * E20-03a (ADR-048) — instalacja PWA (profile `telefon` i `tablet`): manifest (id, shortcuts,
 * screenshots, ikony), przycisk „Zainstaluj aplikację” w „Menu” (telefon) albo w pomocy (tablet), „Pomoc i dane” zamiast „Skróty” na dotyku, instrukcja iOS, tryb
 * samodzielny, skrót `/?panel=budowa`, wyłącznik `MOBILNE_WLACZONE`.
 */

const PRZYCISK = 'Zainstaluj aplikację';

/**
 * Miejsce przycisku (E23-17): telefon (pionowo i poziomo) — arkusz „Menu”; tablet i komputer — pomoc
 * („Skróty”).
 */
async function otworzPomoc(page: Page) {
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) {
    await otworzMenu(page);
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    return;
  }
  await klikNaglowka(page, 'Skróty');
  await expect(page.getByRole('region', { name: 'Skróty klawiaturowe' })).toBeVisible();
}

/** Podstawia zdarzenie `beforeinstallprompt` (po starcie, jak w Chromium) i liczy wywołania `prompt`. */
async function podstawZdarzenie(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __prompty: number };
    w.__prompty = 0;
    window.addEventListener('load', () => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      (e as unknown as { prompt: () => Promise<void> }).prompt = () => {
        w.__prompty += 1;
        return Promise.resolve();
      };
      window.dispatchEvent(e);
    });
  });
}

test('manifest: id, shortcuts, screenshots (pliki o wymiarach z manifestu) i ikony', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const m = await (await request.get('/manifest.webmanifest')).json();
  expect(m.id).toBe('/');
  expect(m.orientation).toBe('any');
  expect(m.shortcuts).toEqual([
    expect.objectContaining({ name: 'Na budowie', url: '/?panel=budowa' }),
  ]);
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(['192x192', '512x512', '512x512']);
  for (const i of m.icons) expect((await request.get(i.src)).ok()).toBe(true);
  expect(m.screenshots.map((s: { form_factor: string }) => s.form_factor).sort()).toEqual([
    'narrow',
    'wide',
  ]);
  for (const s of m.screenshots as { src: string; sizes: string }[]) {
    const odp = await request.get(s.src);
    expect(odp.ok()).toBe(true);
    const png = await odp.body();
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(s.sizes);
  }
});

test('zdarzenie instalacji: przycisk, jedno wywołanie prompt, appinstalled go usuwa', async ({
  page,
}) => {
  await podstawZdarzenie(page);
  await page.goto('/');
  await otworzPomoc(page);
  const przycisk = page.getByRole('button', { name: PRZYCISK });
  await expect(przycisk).toBeVisible();
  await przycisk.click();
  await expect
    .poll(() => page.evaluate(() => (window as never as { __prompty: number }).__prompty))
    .toBe(1);
  await expect(przycisk).toBeHidden();
  // Nowe zdarzenie (jak po odrzuceniu) przywraca przycisk; `appinstalled` znika go na dobre.
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    (e as unknown as { prompt: () => Promise<void> }).prompt = () => Promise.resolve();
    window.dispatchEvent(e);
  });
  await expect(przycisk).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(przycisk).toBeHidden();
});

test('tryb standalone: brak przycisku', async ({ page }) => {
  await podstawZdarzenie(page);
  await page.addInitScript(() => {
    const oryginal = window.matchMedia.bind(window);
    window.matchMedia = (q: string) =>
      q.includes('display-mode: standalone')
        ? ({ ...oryginal('(min-width: 0px)'), matches: true, media: q } as MediaQueryList)
        : oryginal(q);
  });
  await page.goto('/');
  await otworzPomoc(page);
  await page.waitForTimeout(300);
  await expect(page.getByRole('button', { name: PRZYCISK })).toHaveCount(0);
});

test('iOS (navigator.standalone = false, bez zdarzenia): instrukcja w oknie z pułapką fokusu, Esc zamyka', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: false, configurable: true });
    // iPhone/iPad są dotykowe (Safari na macOS nie — osobny test poniżej).
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });
  });
  await page.goto('/');
  await otworzPomoc(page);
  const przycisk = page.getByRole('button', { name: PRZYCISK });
  await przycisk.click();
  const okno = page.getByRole('dialog', { name: /Zainstaluj aplikację na iPhonie/ });
  await expect(okno).toBeVisible();
  await expect(okno).toContainText('Udostępnij');
  await expect(okno).toContainText('Do ekranu początkowego');
  await expect(okno).toBeFocused();
  // Pułapka fokusu: Tab nie wychodzi poza okno.
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab');
    expect(await okno.evaluate((o) => o.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(okno).toBeHidden();
});

test('/?panel=budowa otwiera Plan budowy; nieznana wartość = zwykły start', async ({ page }) => {
  await page.goto('/?panel=budowa');
  await expect(page.getByTestId('plan-budowy')).toBeVisible();
  await expect(page.getByTestId('plan-budowy')).toBeInViewport({ timeout: 5000 });
  await page.goto('/?panel=cokolwiek');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(page.getByTestId('plan-budowy')).toHaveCount(0);
});

test('MOBILNE_WLACZONE = false: brak przycisku instalacji', async ({ page }) => {
  await podstawZdarzenie(page);
  await page.addInitScript(() => {
    (window as unknown as { __PLANER_MOBILNE_WLACZONE__: boolean }).__PLANER_MOBILNE_WLACZONE__ =
      false;
  });
  await page.goto('/');
  await otworzPomoc(page);
  await page.waitForTimeout(300);
  await expect(page.getByRole('button', { name: PRZYCISK })).toHaveCount(0);
});

test('Safari na macOS (navigator.standalone, brak dotyku): bez instrukcji iPhone/iPad', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: false, configurable: true });
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 0, configurable: true });
  });
  await page.goto('/');
  await otworzPomoc(page);
  await expect(page.getByRole('button', { name: PRZYCISK })).toHaveCount(0);
});
