import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';

/*
 * E21-06b (ADR-049 p. 15, ADR-048) — „Pobierz PDF” i „Udostępnij PDF” w panelu list, na wzorcu
 * `listy-dom` (listy fikcyjne + `stan-zero` podstawione w trybie e2e). „Udostępnij” tylko przy
 * dostępnym share (podstawka w `addInitScript`). Wzorzec ma „kto” w etapie `dzialka-formalnosci`
 * (dane osobowe) — zakres tego etapu wymaga zgody RODO, zakres `stan-zero` nie.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const dane = (n: string) =>
  readFileSync(new URL(`../../dane/budowa/listy/${n}`, import.meta.url), 'utf8');
const PLIK = wzor('listy-dom.planer.json');
const LISTY = [
  ...(JSON.parse(wzor('listy-fikcyjne.json')) as unknown[]),
  JSON.parse(dane('stan-zero.json')) as unknown,
];

async function start(page: Page, share: boolean) {
  await page.clock.setFixedTime(new Date('2027-06-19T10:00:00'));
  await page.addInitScript(
    ([listy, udostepnianie]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_LISTY__ = { listy };
      w.__udostepnione = [];
      if (!udostepnianie) return;
      Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (d: { files?: File[] }) => {
          for (const f of d.files ?? []) {
            (w.__udostepnione as unknown[]).push({ nazwa: f.name, typ: f.type, rozmiar: f.size });
          }
        },
      });
    },
    [LISTY, share] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'listy-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(PLIK),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByTestId('plan-budowy').getByRole('tab', { name: 'Listy kontrolne' }).click();
  await expect(page.getByTestId('eksport-list')).toBeVisible();
}

const eksport = (page: Page) => page.getByTestId('eksport-list');
const zakres = (page: Page, etap: string) =>
  eksport(page).getByLabel('Zakres wydruku').selectOption(etap);

async function pobierz(page: Page): Promise<Buffer> {
  const pobranie = page.waitForEvent('download');
  await eksport(page).getByRole('button', { name: 'Pobierz PDF' }).click();
  const d = await pobranie;
  expect(d.suggestedFilename()).toMatch(/^listy-[\w.-]+-2027-06-19\.pdf$/);
  return readFileSync((await d.path()) ?? '');
}

const strony = async (b: Buffer) => (await PDFDocument.load(b)).getPageCount();

test('pobrany PDF całości zaczyna się od %PDF- i ma strony; dane osobowe wymagają zgody', async ({
  page,
}) => {
  await start(page, false);
  // Całość zawiera „kto” (dane osobowe) — najpierw ostrzeżenie; anulowanie nic nie pobiera.
  await expect(page.getByTestId('eksport-list-rodo')).toContainText('RODO');
  await eksport(page).getByRole('button', { name: 'Pobierz PDF' }).click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('dane osobowe');
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  await expect(okno).toHaveCount(0);
  const pobranie = page.waitForEvent('download');
  await eksport(page).getByRole('button', { name: 'Pobierz PDF' }).click();
  await okno.getByRole('button', { name: 'Pobierz plik' }).click();
  const d = await pobranie;
  const b = readFileSync((await d.path()) ?? '');
  expect(b.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(await strony(b)).toBeGreaterThan(0);
  await expect(page.getByTestId('stan-eksportu-list')).toContainText('Zapisano listy-');
});

test('etap bez danych osobowych pobiera się bez pytania; filtr i wersja zmieniają plik', async ({
  page,
}) => {
  await start(page, false);
  await zakres(page, 'stan-zero');
  await expect(page.getByTestId('eksport-list-rodo')).toHaveCount(0);
  const wyjasnienia = await pobierz(page);
  expect(wyjasnienia.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(await strony(wyjasnienia)).toBeGreaterThan(0);
  await eksport(page).getByLabel('Wersja wydruku').selectOption('ze-szczegolami');
  await eksport(page).getByLabel('Które punkty').selectOption('do-zrobienia');
  const szczegoly = await pobierz(page);
  expect(szczegoly.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(szczegoly.equals(wyjasnienia)).toBe(false);
});

test('bez Web Share nie ma „Udostępnij PDF”', async ({ page }) => {
  await start(page, false);
  await expect(eksport(page).getByRole('button', { name: 'Pobierz PDF' })).toBeVisible();
  await expect(eksport(page).getByRole('button', { name: 'Udostępnij PDF' })).toHaveCount(0);
});

test('z Web Share: „Udostępnij PDF” przekazuje ten sam plik co „Pobierz”', async ({ page }) => {
  await start(page, true);
  await zakres(page, 'stan-zero');
  const pobrany = await pobierz(page);
  await eksport(page).getByRole('button', { name: 'Udostępnij PDF' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __udostepnione: unknown[] }).__udostepnione.length,
      ),
    )
    .toBe(1);
  const w = await page.evaluate(
    () =>
      (window as unknown as { __udostepnione: { nazwa: string; typ: string; rozmiar: number }[] })
        .__udostepnione[0],
  );
  expect(w?.typ).toBe('application/pdf');
  expect(w?.nazwa).toMatch(/^listy-.*-2027-06-19\.pdf$/);
  expect(w?.rozmiar).toBe(pobrany.length);
});

test('z Web Share i danymi osobowymi: zgoda przed udostępnieniem, potem „Udostępnij PDF”', async ({
  page,
}) => {
  await start(page, true);
  await eksport(page).getByRole('button', { name: 'Udostępnij PDF' }).click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('dane osobowe');
  await okno.getByRole('button', { name: 'Rozumiem' }).click();
  await eksport(page).getByRole('button', { name: 'Udostępnij PDF' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __udostepnione: unknown[] }).__udostepnione.length,
      ),
    )
    .toBe(1);
});

test('eksport niczego nie zmienia w projekcie (brak operacji do cofnięcia)', async ({ page }) => {
  await start(page, false);
  await zakres(page, 'stan-zero');
  await pobierz(page);
  await expect(page.getByRole('button', { name: /^Cofnij/ })).toBeDisabled();
});
