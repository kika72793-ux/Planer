import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E19-02c — podpowiedzi „co to znaczy” (`<Pojecie>`). Dane do asercji z `dane/poradniki/slownik.json`.
 */

interface Haslo {
  id: string;
  termin: string;
  skrot?: string;
  status: string;
  definicja?: { tekst: string; zrodla: string[] };
}
interface Slownik {
  hasla: Haslo[];
  zrodla: { id: string; url: string }[];
}
const slownik = JSON.parse(readFileSync('dane/poradniki/slownik.json', 'utf8')) as Slownik;
const haslo = (id: string) => {
  const h = slownik.hasla.find((x) => x.id === id);
  if (!h) throw new Error(`brak hasła ${id}`);
  return h;
};
const bezDefinicji = haslo('sso');
const zDefinicja =
  slownik.hasla.find((h) => h.definicja && h.id === 'stan-zero') ?? haslo('stan-zero');

const plan = (page: Page) => page.getByTestId('plan-budowy');
const okno = (page: Page) => page.getByRole('dialog', { name: 'Poradniki i słownik' });

async function otworz(page: Page) {
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
}
const przycisk = (page: Page, tekst: string) =>
  plan(page).getByTestId('slowniczek').getByRole('button', { name: tekst, exact: true });

test('dane: hasło SSO bez definicji, „stan zero” ma definicję lub status', () => {
  expect(bezDefinicji.definicja).toBeUndefined();
  expect(zDefinicja.id).toBe('stan-zero');
});

test('podpowiedź „SSO”: „Definicja czeka na sprawdzone źródło”, aria, Esc, fokus zostaje', async ({
  page,
}) => {
  await otworz(page);
  const b = przycisk(page, bezDefinicji.skrot ?? 'SSO');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await b.focus();
  await page.keyboard.press('Enter');
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  const region = plan(page).getByRole('region', { name: `Co to znaczy: ${bezDefinicji.termin}` });
  await expect(region).toBeVisible();
  await expect(b).toHaveAttribute('aria-controls', (await region.getAttribute('id')) ?? '');
  await expect(region.getByTestId('pojecie-brak')).toHaveText(
    'Definicja czeka na sprawdzone źródło.',
  );
  await page.keyboard.press('Escape');
  await expect(region).toHaveCount(0);
  await expect(b).toBeFocused();
  await b.click();
  await b.click();
  await expect(b).toHaveAttribute('aria-expanded', 'false');
});

test('podpowiedź z definicją: tekst i źródło z danych, „Więcej w słowniku” otwiera hasło', async ({
  page,
}) => {
  const h = haslo('stan-zero');
  await otworz(page);
  const b = przycisk(page, 'stan zero');
  await b.click();
  const region = plan(page).getByRole('region', { name: `Co to znaczy: ${h.termin}` });
  if (h.definicja) {
    await expect(region.getByTestId('pojecie-definicja')).toHaveText(h.definicja.tekst);
    const z = slownik.zrodla.find((x) => x.id === h.definicja?.zrodla[0]);
    const link = region.locator(`a[href="${z?.url}"]`);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener noreferrer/);
  } else {
    await expect(region.getByTestId('pojecie-brak')).toBeVisible();
  }
  const wiecej = region.getByRole('button', { name: 'Więcej w słowniku' });
  await wiecej.click();
  await expect(okno(page)).toBeVisible();
  await expect(okno(page).getByTestId('haslo')).toBeVisible();
  await expect(okno(page).getByRole('heading', { name: h.termin })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(okno(page)).toHaveCount(0);
  await expect(wiecej).toBeFocused();
});

test('„Więcej w poradniku” otwiera okno na poradniku hasła; zamknięcie wraca fokusem', async ({
  page,
}) => {
  const indeks = JSON.parse(readFileSync('dane/poradniki/indeks.json', 'utf8')) as {
    poradniki: { slug: string; tytul: string; status: string }[];
  };
  const etykiety: Record<string, string> = {
    'stan-zero': 'stan zero',
    sso: 'SSO',
    ssz: 'SSZ',
    strop: 'strop',
    wieniec: 'wieniec',
    'dziennik-budowy': 'dziennik budowy',
    'kierownik-budowy': 'kierownik budowy',
    'odbior-budynku': 'odbiór budynku',
  };
  const h = slownik.hasla.find(
    (x) =>
      etykiety[x.id] &&
      (x as { poradniki?: string[] }).poradniki?.some((s) =>
        indeks.poradniki.some((p) => p.slug === s && p.status !== 'planowany'),
      ),
  );
  if (!h) throw new Error('brak hasła z poradnikiem');
  const slug = (h as { poradniki?: string[] }).poradniki?.find((s) =>
    indeks.poradniki.some((p) => p.slug === s && p.status !== 'planowany'),
  );
  const tytul = indeks.poradniki.find((p) => p.slug === slug)?.tytul ?? '?';
  await otworz(page);
  await przycisk(page, etykiety[h.id] ?? '?').click();
  const wiecej = plan(page).getByRole('button', { name: 'Więcej w poradniku' });
  await wiecej.click();
  await expect(okno(page).getByTestId('poradnik')).toBeVisible();
  await expect(okno(page).getByRole('heading', { name: tytul })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(okno(page)).toHaveCount(0);
  await expect(wiecej).toBeFocused();
});

test('Esc na odnośniku źródła w podpowiedzi zwraca fokus na przycisk podpowiedzi', async ({
  page,
}) => {
  await otworz(page);
  const b = przycisk(page, 'stan zero');
  await b.click();
  const link = plan(page).getByTestId('pojecie').locator('a').first();
  if ((await link.count()) > 0) {
    await link.focus();
    await page.keyboard.press('Escape');
    await expect(b).toBeFocused();
    await expect(b).toHaveAttribute('aria-expanded', 'false');
  }
});

test('podpowiedzi w kosztorysie, procedurach i planie miejscowym', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('kosztorys')).toBeVisible();
  const vat = page.getByTestId('kosztorys').getByRole('button', { name: 'VAT', exact: true });
  await vat.click();
  await expect(
    page.getByRole('region', { name: `Co to znaczy: ${haslo('vat').termin}` }),
  ).toBeVisible();
  await expect(
    page.getByTestId('lista-kontrolna').getByRole('button', { name: 'zgłoszenie', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByTestId('plan-miejscowy').getByRole('button', { name: 'MPZP', exact: true }),
  ).toBeVisible();
});

test('cele dotyku podpowiedzi ≥ 44 px (telefon)', async ({ page }, info) => {
  test.skip(info.project.name !== 'telefon', 'tylko telefon');
  await otworz(page);
  const b = przycisk(page, 'SSO');
  await b.scrollIntoViewIfNeeded();
  const box = await b.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(43.5);
  await b.click();
  const wiecej = plan(page).getByRole('button', { name: 'Więcej w słowniku' });
  const w = await wiecej.boundingBox();
  expect(w?.height ?? 0).toBeGreaterThanOrEqual(43.5);
});

test('offline: podpowiedź działa po instalacji SW', async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(plan(page)).toBeVisible();
  await przycisk(page, 'SSO').click();
  await expect(
    plan(page).getByRole('region', { name: `Co to znaczy: ${bezDefinicji.termin}` }),
  ).toBeVisible();
  await expect(plan(page).getByTestId('pojecie-brak')).toBeVisible();
  await context.setOffline(false);
});

test('wyłącznik: bez poradników podpowiedzi są zwykłym tekstem', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__PLANER_PORADNIKI_WLACZONE__ = false;
  });
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  await expect(plan(page).getByTestId('slowniczek')).toContainText('SSO');
  await expect(plan(page).getByTestId('slowniczek').getByRole('button')).toHaveCount(0);
});
