import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E22-06c — sekcja „Energia” panelu „Zgodność” na wzorcu `energia-dom`. U każdej przegrody i wynik wobec
 * zestawu fikcyjnego `TEST-U` = `energia-dom.oczekiwane.json` (niezależny skrypt `energia-licz.py`); zestaw
 * produkcyjny (WT-2024 bez progów) = „czeka na tekst jednolity”. Zestaw podstawia `window.__PLANER_ZESTAW__`
 * (tylko `--mode e2e`). Czas aplikacji jest ustalony na dzień z pliku oczekiwanego.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const PROJEKT = wzor('energia-dom.planer.json');
const ZESTAW: unknown = (
  JSON.parse(wzor('energia-dom.reguly-fikcyjne.json')) as { zestaw: unknown }
).zestaw;
interface Oczekiwane {
  dzien: string;
  przegrody: {
    przegrodaId: string;
    uMW: number | null;
    uMaxMW: number | null;
    status: string;
    powod?: string;
  }[];
}
const OCZEKIWANE = JSON.parse(wzor('energia-dom.oczekiwane.json')) as Oczekiwane;

type Preferencja = 'ekspert' | 'domyslna';

async function otworz(
  page: Page,
  o: { preferencja?: Preferencja; fikcyjny?: boolean; plik?: string } = {},
) {
  const { preferencja = 'ekspert', fikcyjny = true, plik = PROJEKT } = o;
  await page.clock.setFixedTime(new Date(`${OCZEKIWANE.dzien}T10:00:00`));
  await page.addInitScript(
    ([zestaw, ekspert]) => {
      if (zestaw) (window as unknown as Record<string, unknown>).__PLANER_ZESTAW__ = zestaw;
      if (ekspert) {
        localStorage.setItem(
          'planer-dzialki:funkcje',
          JSON.stringify({ v: 1, f: 2, z: 'ekspert', wyl: [] }),
        );
      }
    },
    [fikcyjny ? ZESTAW : null, preferencja === 'ekspert'] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'energia-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(plik),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const panel = (page: Page) => page.getByTestId('panel-energii');
const przegroda = (page: Page, id: string): Locator =>
  panel(page).locator(`[data-testid="przegroda"][data-id="${id}"]`);
const cofnijPrzycisk = (page: Page) => page.getByRole('button', { name: /^Cofnij/ });
/** U w W/(m²·K) z trzema miejscami po przecinku — zapis z oczekiwanych mW (bez kodu aplikacji). */
const wU = (mw: number) => `${Math.floor(mw / 1000)},${String(mw % 1000).padStart(3, '0')}`;

test('U każdej przegrody i ocena wobec zestawu fikcyjnego = energia-dom.oczekiwane.json', async ({
  page,
}) => {
  await otworz(page);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByTestId('przegroda')).toHaveCount(OCZEKIWANE.przegrody.length);
  await expect(page.getByTestId('plakietka-energii-panel')).toContainText(
    'orientacyjnie — bez mostków i poprawek',
  );
  for (const w of OCZEKIWANE.przegrody) {
    const karta = przegroda(page, w.przegrodaId);
    await expect(karta).toHaveAttribute('data-umw', String(w.uMW ?? ''));
    await expect(karta).toHaveAttribute('data-status', w.status);
    const ocena = karta.getByTestId('ocena-wt');
    await expect(ocena).toHaveAttribute('data-umax', String(w.uMaxMW ?? ''));
    if (w.uMW === null) {
      await expect(karta.getByTestId('wartosc-u')).toContainText('nie można policzyć');
      await expect(ocena).toContainText('brak oporów przejmowania');
    } else {
      await expect(karta.getByTestId('wartosc-u')).toContainText(`U = ${wU(w.uMW)} W/(m²·K)`);
    }
    if (w.status === 'spelnia') await expect(ocena).toContainText('Spełnia');
    if (w.status === 'nie-spelnia') await expect(ocena).toContainText('Nie spełnia');
    if (w.powod === 'czeka-na-tekst') {
      await expect(ocena).toContainText('Brak wartości granicznej — czeka na tekst jednolity');
    }
    await expect(karta.getByTestId('plakietka-energii')).toContainText('orientacyjnie');
  }
});

test('zestaw produkcyjny: brak wartości granicznych — „czeka na tekst jednolity”', async ({
  page,
}) => {
  await otworz(page, { fikcyjny: false });
  for (const w of OCZEKIWANE.przegrody) {
    const karta = przegroda(page, w.przegrodaId);
    await expect(karta).toHaveAttribute('data-umw', String(w.uMW ?? ''));
    await expect(karta).toHaveAttribute('data-status', 'brak-danych');
    const ocena = karta.getByTestId('ocena-wt');
    await expect(ocena).toHaveAttribute('data-umax', '');
    await expect(ocena).toContainText(
      w.uMW === null ? 'brak oporów przejmowania' : 'czeka na tekst jednolity',
    );
  }
});

test('dodanie warstwy to jedna operacja, „Cofnij” przywraca', async ({ page }) => {
  await otworz(page);
  const karta = przegroda(page, 'sciana-zew');
  await expect(karta).toHaveAttribute('data-umw', '246');
  await expect(karta.getByTestId('warstwa')).toHaveCount(3);
  await expect(cofnijPrzycisk(page)).toBeDisabled();
  await karta.getByRole('button', { name: 'Dodaj warstwę: Ściana zewnętrzna' }).click();
  const formularz = karta.getByRole('form', { name: 'Nowa warstwa: Ściana zewnętrzna' });
  await formularz.getByLabel('Nazwa warstwy').fill('Płyta');
  await formularz.getByLabel('Grubość warstwy (mm)').fill('13');
  await formularz.getByLabel('λ nowej warstwy (W/(m·K))').fill('0,230');
  await formularz.getByRole('button', { name: 'Zapisz warstwę' }).click();
  // Wartość policzona niezależnie (fractions): 15/700 + 120/770 + 150/40 + 13/230 + 0,13 → 243 mW/(m²·K).
  await expect(karta).toHaveAttribute('data-umw', '243');
  await expect(karta.getByTestId('warstwa')).toHaveCount(4);
  await expect(karta.getByTestId('wartosc-u')).toContainText('U = 0,243 W/(m²·K)');
  await cofnijPrzycisk(page).click();
  await expect(karta).toHaveAttribute('data-umw', '246');
  await expect(karta.getByTestId('warstwa')).toHaveCount(3);
  await expect(cofnijPrzycisk(page)).toBeDisabled();
});

test('λ z czterema miejscami po przecinku: komunikat, bez operacji', async ({ page }) => {
  await otworz(page);
  const karta = przegroda(page, 'sciana-zew');
  // Formularz nowej warstwy.
  await karta.getByRole('button', { name: 'Dodaj warstwę: Ściana zewnętrzna' }).click();
  const formularz = karta.getByRole('form', { name: 'Nowa warstwa: Ściana zewnętrzna' });
  await formularz.getByLabel('Nazwa warstwy').fill('Płyta');
  await formularz.getByLabel('Grubość warstwy (mm)').fill('13');
  await formularz.getByLabel('λ nowej warstwy (W/(m·K))').fill('0,0315');
  await formularz.getByRole('button', { name: 'Zapisz warstwę' }).click();
  await expect(formularz.getByRole('alert')).toContainText('najwyżej trzy miejsca po przecinku');
  await formularz.getByRole('button', { name: 'Anuluj' }).click();
  // Pole λ istniejącej warstwy.
  const lambda = karta.getByTestId('warstwa').nth(2).getByLabel('λ (W/(m·K))');
  await lambda.fill('0,0315');
  await lambda.press('Enter');
  await expect(karta.getByTestId('warstwa').nth(2).getByRole('alert')).toContainText(
    'najwyżej trzy miejsca po przecinku',
  );
  await expect(karta).toHaveAttribute('data-umw', '246');
  await expect(cofnijPrzycisk(page)).toBeDisabled();
  // Poprawna wartość: jedna operacja (λ 0,035 zamiast 0,040 → większy opór, mniejsze U).
  await lambda.fill('0,035');
  await lambda.press('Enter');
  await expect(karta).not.toHaveAttribute('data-umw', '246');
  await cofnijPrzycisk(page).click();
  await expect(karta).toHaveAttribute('data-umw', '246');
});

test('zestaw „Pełny” (domyślny): sekcji brak; „Ekspert”: jest; plik bez zmian', async ({
  page,
}) => {
  await otworz(page, { preferencja: 'domyslna' });
  await expect(page.getByTestId('panel-zgodnosci')).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const zapis = JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as {
    energy: unknown;
  };
  expect(zapis.energy).toEqual((JSON.parse(PROJEKT) as { energy: unknown }).energy);
  const druga = await page.context().newPage();
  await otworz(druga, { preferencja: 'ekspert' });
  await expect(panel(druga)).toBeVisible();
});

test('dodanie okna z klawiatury, usunięcie i „Cofnij”; cele dotyku i brak przewijania w poziomie', async ({
  page,
  isMobile,
}) => {
  await otworz(page);
  const dodaj = panel(page).getByRole('button', { name: 'Dodaj przegrodę', exact: true });
  await dodaj.scrollIntoViewIfNeeded();
  if (isMobile) expect((await dodaj.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await dodaj.focus();
  await page.keyboard.press('Enter');
  const formularz = panel(page).getByRole('form', { name: 'Nowa przegroda' });
  await formularz.getByLabel('Rodzaj przegrody').selectOption('window');
  const u = formularz.getByLabel('U z karty producenta (W/(m²·K))');
  await u.fill('0,9');
  await u.press('Enter');
  const okno = przegroda(page, 'przegroda-1');
  await expect(okno).toHaveAttribute('data-kind', 'window');
  await expect(okno).toHaveAttribute('data-umw', '900');
  await expect(okno.getByTestId('ocena-wt')).toHaveAttribute('data-status', 'spelnia');
  await okno.getByRole('button', { name: 'Usuń przegrodę: Okno' }).click();
  await expect(okno).toHaveCount(0);
  await cofnijPrzycisk(page).click();
  await expect(okno).toHaveCount(1);
  await cofnijPrzycisk(page).click();
  await expect(okno).toHaveCount(0);
  if (isMobile) {
    for (const nazwa of ['Dodaj warstwę: Dach', 'Usuń przegrodę: Dach']) {
      const przycisk = przegroda(page, 'dach').getByRole('button', { name: nazwa });
      await przycisk.scrollIntoViewIfNeeded();
      expect((await przycisk.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    const nadmiar = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(nadmiar).toBeLessThanOrEqual(0);
  }
});
