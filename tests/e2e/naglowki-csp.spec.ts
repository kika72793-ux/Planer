import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { hasheSkryptow } from '../../naglowki';
import { uruchomSerwer } from './serwerNaglowkow';
import { klikNaglowka } from './naglowek';

/*
 * E23-07 (ADR-050 p. 7): build z nagłówkami bezpieczeństwa z `naglowki.json` (serwer statyczny
 * odtwarzający `dist/_headers`) — scenariusz start, rysowanie/edycja, 3D, zdjęcie 3D, PDF, zdjęcie
 * z aparatu, zapis pliku, offline. Wymagane: 0 zdarzeń `securitypolicyviolation` i 0 błędów CSP w
 * konsoli. Katalog: `dist` (build e2e = ta sama paczka co produkcyjna) albo `PLANER_CSP_DIST`.
 */
const KATALOG = join(process.cwd(), process.env['PLANER_CSP_DIST'] ?? 'dist');
const GENERATOR = join(process.cwd(), 'tests/wzorcowe/zdjecia/generuj.mjs');

test('CSP: pełny scenariusz bez naruszeń (start, rysowanie, 3D, zdjęcie, PDF, zdjęcie z aparatu, offline)', async ({
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Scenariusz CSP sprawdzamy na desktopie.');
  test.slow();
  const serwer = await uruchomSerwer(KATALOG);
  const kontekst = await browser.newContext({ baseURL: serwer.adres, acceptDownloads: true });
  const naruszenia: string[] = [];
  const bledyCsp: string[] = [];
  await kontekst.exposeBinding('__zglosCsp', (_zrodlo, opis: string) => {
    naruszenia.push(opis);
  });
  await kontekst.addInitScript(() => {
    localStorage.setItem('planer-sw', '1');
    document.addEventListener('securitypolicyviolation', (e) => {
      void (window as never as { __zglosCsp: (o: string) => void }).__zglosCsp(
        `${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`,
      );
    });
  });
  const page = await kontekst.newPage();
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to|CSP/i.test(m.text())) bledyCsp.push(m.text());
  });
  page.on('pageerror', (e) => bledyCsp.push(`pageerror: ${e.message}`));

  try {
    // Nagłówki faktycznie dotarły do dokumentu.
    const odp = await page.goto('/');
    expect(odp?.headers()['content-security-policy']).toBe(serwer.csp);
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);

    await test.step('Rysowanie i edycja', () => rysowanieIEdycja(page));
    await test.step('Widok 3D i zdjęcie', () => widok3DIZdjecie(page));
    await test.step('Eksport PDF i zapis pliku', () => eksportPdfIZapis(page));
    await test.step('Zdjęcie z aparatu', () => zdjecieZAparatu(page));
    await test.step('Offline', () => offline(page, kontekst));
  } finally {
    await kontekst.close();
    await serwer.zamknij();
  }
  expect(naruszenia, `naruszenia CSP:\n${naruszenia.join('\n')}`).toEqual([]);
  expect(bledyCsp, `błędy w konsoli:\n${bledyCsp.join('\n')}`).toEqual([]);
});

async function rysowanieIEdycja(page: Page) {
  await page.getByRole('button', { name: 'Narysuj granicę od nowa' }).click();
  const wpis = page.getByLabel('Wpis z klawiatury');
  for (const t of ['0;0', '15<0', '30<90', '15<180', '']) {
    await wpis.fill(t);
    await wpis.press('Enter');
  }
  await expect(page.getByTestId('pole-dzialki')).toHaveText('pole 450,00 m²');
  await page.getByRole('button', { name: /^Dodaj: garaż/ }).click();
  await expect(page.locator('[aria-label="Obiekty"] [data-obiekt-id="garaz-1"]')).toBeVisible();
}

async function widok3DIZdjecie(page: Page) {
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });
  await expect(page.getByTestId('scena-3d').locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Zdjęcie', exact: true }).click();
  const menu = page.getByRole('menu', { name: 'Zdjęcie widoku 3D' });
  await expect(menu).toBeVisible();
  const pobranie = page.waitForEvent('download', { timeout: 60_000 });
  await menu.getByRole('menuitem', { name: 'Ekran' }).click();
  expect((await pobranie).suggestedFilename()).toMatch(/\.png$/);
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.locator('section[aria-label="Rzut 2D"]')).toBeVisible();
}

async function eksportPdfIZapis(page: Page) {
  await klikNaglowka(page, 'Eksport PDF');
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel).toBeVisible();
  const pdf = page.waitForEvent('download', { timeout: 60_000 });
  await panel.getByRole('button', { name: 'Pobierz PDF' }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  await expect(panel.getByRole('status')).toContainText('Zapisano');

  const plik = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  expect((await plik).suggestedFilename()).toMatch(/\.planer\.json$/);
}

async function zdjecieZAparatu(page: Page) {
  const g = (await import(pathToFileURL(GENERATOR).href)) as {
    zrobJpeg(o: { szerokosc: number; wysokosc: number; orientacja?: number }): Buffer;
  };
  await page.getByTestId('plan-budowy').getByRole('button', { name: 'Utwórz plan budowy' }).click();
  const formularz = page.getByTestId('notatnik-budowy').getByTestId('formularz-wpisu');
  await expect(formularz).toBeVisible();
  await formularz.getByTestId('zdjecie-aparat').setInputFiles({
    name: 'IMG_0001.jpg',
    mimeType: 'image/jpeg',
    buffer: g.zrobJpeg({ szerokosc: 1200, wysokosc: 900, orientacja: 6 }),
  });
  const miniatura = formularz.getByTestId('miniatura');
  await expect(miniatura).toBeVisible();
  await expect
    .poll(() => miniatura.evaluate((e: HTMLImageElement) => e.naturalWidth))
    .toBeGreaterThan(0);
}

async function offline(page: Page, kontekst: BrowserContext) {
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await kontekst.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(page.getByTestId('stan-sieci').filter({ hasText: 'Offline' })).toBeVisible();
  await page.getByRole('button', { name: /^Dodaj: garaż/ }).click();
  await expect(page.getByText('Zapisano w przeglądarce')).toBeVisible();
  await kontekst.setOffline(false);
}

test('CSP: detektor działa — skrypt wbudowany jest blokowany i zgłaszany', async ({
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Kontrola detektora na desktopie.');
  const serwer = await uruchomSerwer(KATALOG);
  const kontekst = await browser.newContext({ baseURL: serwer.adres });
  try {
    const page = await kontekst.newPage();
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    const wynik = await page.evaluate(
      () =>
        new Promise<{ dyrektywy: string[] }>((ok) => {
          const dyrektywy: string[] = [];
          document.addEventListener('securitypolicyviolation', (e) => {
            dyrektywy.push(e.violatedDirective);
            ok({ dyrektywy });
          });
          const skrypt = document.createElement('script');
          skrypt.textContent = 'window.__wbudowany = 1';
          document.head.append(skrypt);
        }),
    );
    expect(wynik.dyrektywy.every((d) => d.startsWith('script-src'))).toBe(true);
    expect(await page.evaluate(() => '__wbudowany' in window)).toBe(false);
  } finally {
    await kontekst.close();
    await serwer.zamknij();
  }
});

test('artefakty dist: _headers z hashami z index.html, bez map źródeł', async () => {
  const wszystkie = (katalog: string): string[] =>
    readdirSync(katalog, { withFileTypes: true }).flatMap((w) =>
      w.isDirectory() ? wszystkie(join(katalog, w.name)) : [join(katalog, w.name)],
    );
  const pliki = wszystkie(KATALOG);
  expect(pliki.filter((p) => p.endsWith('.map'))).toEqual([]);
  for (const js of pliki.filter((p) => p.endsWith('.js'))) {
    expect(readFileSync(js, 'utf8'), js).not.toMatch(/\/\/# sourceMappingURL=/);
  }
  expect(existsSync(join(KATALOG, '404.html'))).toBe(true);
  expect(existsSync(join(KATALOG, 'og-obraz.png'))).toBe(true);
  const naglowki = readFileSync(join(KATALOG, '_headers'), 'utf8');
  const hashe = hasheSkryptow(readFileSync(join(KATALOG, 'index.html'), 'utf8'));
  expect(hashe).toHaveLength(2);
  for (const h of hashe) expect(naglowki).toContain(h);
  expect(naglowki).toContain("script-src 'self' " + hashe.join(' ') + ';');
  const sitemap = readFileSync(join(KATALOG, 'sitemap.xml'), 'utf8');
  expect(sitemap).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});
