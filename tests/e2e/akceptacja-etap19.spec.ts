import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/*
 * E19-04 — test akceptacyjny etapu 19 (poradniki i słownik), desktop + telefon, na PRAWDZIWYCH
 * danych `dane/poradniki` (asercje czytają dane, na sztywno tylko plakietka i nazwy kontrolek):
 *  1. Plan budowy → krok → „Poradnik” → poradnik (plakietka, pełne zastrzeżenie, źródła-linki,
 *     przepis „do uzupełnienia — sprawdź w urzędzie”) → pojęcie → hasło słownika → wyszukiwanie →
 *     zamknięcie i zwrot fokusu; otwarcie okna nie zmienia historii projektu.
 *  2. Podpowiedź „co to znaczy” w kosztorysie.  3. Offline po pierwszym wczytaniu.
 *  4. JS startowy ≤ 490 kB (poradniki i słownik poza startem).
 */

const czytaj = <T>(sciezka: string): T => JSON.parse(readFileSync(sciezka, 'utf8')) as T;

interface Poradnik {
  slug: string;
  tytul: string;
  zrodla: { id: string; tytul: string; url: string; dostep: string }[];
  pojecia?: string[];
  odwolania?: { zestaw: string; klucz: string }[];
}
interface Indeks {
  zastrzezenie: string;
  poradniki: { slug: string; tytul: string }[];
}
interface Slownik {
  hasla: { id: string; termin: string; skrot?: string }[];
}
interface Proces {
  etapy: {
    id: string;
    nazwa: string;
    kroki: { id: string; nazwa: string; poradnik?: string }[];
  }[];
}

const indeks = czytaj<Indeks>('dane/poradniki/indeks.json');
const slownik = czytaj<Slownik>('dane/poradniki/slownik.json');
const proces = czytaj<Proces>('dane/budowa/proces.json');
const poradnik = (slug: string) => czytaj<Poradnik>(`dane/poradniki/${slug}.json`);
const PLAKIETKA = 'wersja robocza — niesprawdzona przez specjalistę';
const PRZEPIS_BRAK = 'do uzupełnienia — sprawdź w urzędzie';

// Krok z własnym poradnikiem, który ma pojęcia i odwołania do przepisów (z danych).
const etap = proces.etapy.find((e) =>
  e.kroki.some((k) => {
    if (!k.poradnik) return false;
    const p = poradnik(k.poradnik);
    return (p.pojecia ?? []).length > 0 && (p.odwolania ?? []).length > 0;
  }),
);
const krok = etap?.kroki.find((k) => k.poradnik !== undefined);
const dane = krok?.poradnik ? poradnik(krok.poradnik) : undefined;
const tytulPoradnika = indeks.poradniki.find((p) => p.slug === krok?.poradnik)?.tytul ?? '?';
const haslo = slownik.hasla.find((h) => h.id === dane?.pojecia?.[0]);

const plan = (page: Page) => page.getByTestId('plan-budowy');
const okno = (page: Page) => page.getByRole('dialog', { name: 'Poradniki i słownik' });

test('dane testowe są kompletne', () => {
  expect(etap).toBeDefined();
  expect(krok).toBeDefined();
  expect(dane?.zrodla.length).toBeGreaterThanOrEqual(3);
  expect(haslo).toBeDefined();
  expect(slownik.hasla.find((h) => h.skrot === 'SSO')).toBeDefined();
});

test('plan budowy → krok → Poradnik → przepis, pojęcie, hasło, wyszukiwanie → zamknięcie i fokus', async ({
  page,
}) => {
  if (!etap || !krok || !dane || !haslo) throw new Error('brak danych');
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
  const e = plan(page).getByTestId(`etap-${etap.id}`);
  await e.getByRole('button').first().click();
  const k = plan(page).getByTestId(`krok-${krok.id}`);
  await k.getByRole('button').first().click();
  const cofnij = page.getByRole('button', { name: /^Cofnij/ });
  const przedOtwarciem = {
    wylaczony: await cofnij.isDisabled(),
    nazwa: await cofnij.getAttribute('aria-label'),
  };

  const wejscie = k.getByRole('button', { name: `Poradnik: ${krok.nazwa}` });
  await wejscie.click();
  const o = okno(page);
  await expect(o).toBeVisible();
  await expect(o.getByRole('heading', { name: tytulPoradnika })).toBeVisible();

  // Plakietka, pełne zastrzeżenie, źródła jako linki z datą dostępu.
  await expect(o.getByTestId('plakietka')).toHaveText(PLAKIETKA);
  await expect(o.getByTestId('zastrzezenie')).toHaveText(indeks.zastrzezenie);
  for (const z of dane.zrodla) {
    const link = o.getByTestId('zrodla').locator(`a[href="${z.url}"]`);
    await expect(link).toHaveText(z.tytul);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    await expect(link).toHaveAttribute('rel', /noreferrer/);
    await expect(o.getByTestId('zrodla')).toContainText(z.dostep);
  }

  // Przepisy: odwołania bez wpisanych reguł → „do uzupełnienia — sprawdź w urzędzie”.
  const przepisy = o.getByTestId('przepisy').getByTestId('odwolanie');
  await expect(przepisy).toHaveCount(dane.odwolania?.length ?? -1);
  for (const od of dane.odwolania ?? [])
    await expect(o.locator(`[data-klucz="${od.zestaw}/${od.klucz}"]`)).toContainText(PRZEPIS_BRAK);

  // Pojęcie z poradnika → hasło w słowniku.
  await o.getByRole('button', { name: haslo.termin, exact: true }).click();
  await expect(o.getByTestId('haslo')).toBeVisible();
  await expect(o.getByRole('heading', { name: haslo.termin })).toBeVisible();
  await expect(o.getByRole('tab', { name: 'Słownik' })).toHaveAttribute('aria-selected', 'true');

  // Wyszukiwanie (wielkość liter i polskie znaki bez znaczenia).
  const pole = o.getByRole('searchbox');
  const pierwszy = async (q: string) => {
    await pole.focus();
    await pole.fill(q);
    const wyniki = o.getByTestId('wyniki').getByRole('button');
    await expect(wyniki.first()).toBeVisible();
    return (await wyniki.first().innerText()).trim();
  };
  const sso = slownik.hasla.find((h) => h.skrot === 'SSO');
  const trafienie = await pierwszy('sso');
  expect(trafienie).toContain(sso?.termin ?? '?');
  expect(await pierwszy('SSO')).toBe(trafienie);
  const zPolskimi = slownik.hasla.find((h) => /[ąćęłńóśźż]/i.test(h.termin) && !h.skrot);
  const bez = (zPolskimi?.termin ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[łŁ]/g, (c) => (c === 'ł' ? 'l' : 'L'));
  expect(bez).not.toBe(zPolskimi?.termin);
  expect(await pierwszy(bez)).toBe(await pierwszy(zPolskimi?.termin ?? ''));
  await pole.fill('zzzqqq');
  await expect(o.getByText('Nic nie znaleziono.')).toBeVisible();

  // Zamknięcie: fokus wraca na przycisk „Poradnik”, historia projektu bez zmian.
  await o.getByRole('button', { name: 'Zamknij' }).click();
  await expect(o).toHaveCount(0);
  await expect(wejscie).toBeFocused();
  expect(await cofnij.isDisabled()).toBe(przedOtwarciem.wylaczony);
  expect(await cofnij.getAttribute('aria-label')).toBe(przedOtwarciem.nazwa);
});

test('podpowiedź „co to znaczy” w kosztorysie i „Więcej w słowniku”', async ({ page }) => {
  const vat = slownik.hasla.find((h) => h.id === 'vat');
  if (!vat) throw new Error('brak hasła VAT');
  await page.goto('/');
  await expect(page.getByTestId('kosztorys')).toBeVisible();
  const przycisk = page
    .getByTestId('kosztorys')
    .getByRole('button', { name: vat.skrot ?? 'VAT', exact: true });
  await przycisk.focus();
  await page.keyboard.press('Enter');
  await expect(przycisk).toHaveAttribute('aria-expanded', 'true');
  const region = page.getByRole('region', { name: `Co to znaczy: ${vat.termin}` });
  await expect(region).toBeVisible();
  const wiecej = region.getByRole('button', { name: 'Więcej w słowniku' });
  await wiecej.click();
  await expect(okno(page).getByRole('heading', { name: vat.termin })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(okno(page)).toHaveCount(0);
  await expect(wiecej).toBeFocused();
});

test('offline po pierwszym wczytaniu: poradnik, źródła i słownik bez sieci', async ({
  page,
  context,
}) => {
  if (!dane) throw new Error('brak danych');
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(plan(page)).toBeVisible();
  await page.locator('header').getByRole('button', { name: 'Poradniki', exact: true }).click();
  await okno(page).getByRole('button', { name: tytulPoradnika }).first().click();
  await expect(okno(page).getByTestId('poradnik')).toBeVisible();
  await expect(okno(page).getByTestId('zastrzezenie')).toHaveText(indeks.zastrzezenie);
  await expect(okno(page).getByTestId('zrodla').locator('a')).toHaveCount(dane.zrodla.length);
  await okno(page).getByRole('tab', { name: 'Słownik' }).click();
  await expect(okno(page).getByTestId('lista-hasel')).toBeVisible();
  const pole = okno(page).getByRole('searchbox');
  await pole.focus();
  await pole.fill('sso');
  await expect(okno(page).getByTestId('wyniki').getByRole('button').first()).toBeVisible();
  await context.setOffline(false);
});

test('budżet: JS startowy ≤ 487 277 B (cel ADR-044; poradniki i słownik poza startem)', async ({
  browser,
}, testInfo) => {
  testInfo.setTimeout(120_000);
  const kontekst = await browser.newContext(testInfo.project.use);
  const page = await kontekst.newPage();
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const js = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => /\.js(\?|$)/.test(e.name))
      .reduce((s, e) => s + (e as PerformanceResourceTiming).decodedBodySize, 0),
  );
  await kontekst.close();
  expect(js, `JS startowy: ${js} B`).toBeGreaterThan(0);
  expect(js, `JS startowy: ${js} B`).toBeLessThanOrEqual(490_000);
  // Cel ADR-044 liczymy sumą plików z `dist/index.html` (script + modulepreload) — tak jak dziennik —
  // w buildzie PRODUKCYJNYM: build e2e (`--mode e2e`) zawiera haki testowe flag i jest większy
  // o ok. 0,3 kB, a pomiar `decodedBodySize` powyżej liczy też kawałki doczytane przed networkidle
  // (jego próg to limit 490 000 B, nie cel).
  const wyjscie = mkdtempSync(join(tmpdir(), `planer-start-${testInfo.project.name}-`));
  execSync(`npx vite build --outDir ${wyjscie} --emptyOutDir`, { stdio: 'pipe' });
  const html = readFileSync(join(wyjscie, 'index.html'), 'utf8');
  const pliki = new Set(
    [...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1] as string),
  );
  let suma = 0;
  for (const f of pliki) suma += statSync(join(wyjscie, f)).size;
  rmSync(wyjscie, { recursive: true, force: true });
  expect(pliki.size).toBeGreaterThan(10);
  expect(suma, `JS startowy (build produkcyjny, suma z index.html): ${suma} B`).toBeLessThanOrEqual(
    487_277,
  );
});
