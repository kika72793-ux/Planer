import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E16-04b — panel „Notatnik budowy”: wpisy (dodanie, edycja, usunięcie, cofnij/ponów, filtr), zdjęcia
 * z pliku (miniatura, tylko id w pliku projektu, zastępnik po utracie magazynu), zastrzeżenie i ostrzeżenie
 * RODO przy zapisie pliku, offline, cele dotyku na telefonie.
 */

/** Najmniejszy poprawny PNG (1 × 1 px). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

interface Zapisany {
  construction?: {
    contractors: { id: string; name: string; contact?: string }[];
    journal: { id: string; date: string; kind: string; text: string; photos: string[] }[];
  };
}

const notatnik = (page: Page) => page.getByTestId('notatnik-budowy');
const formularz = (page: Page) => notatnik(page).getByTestId('formularz-wpisu');
const wpisy = (page: Page) => notatnik(page).getByTestId('wpis');

async function otworz(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const plan = page.getByTestId('plan-budowy');
  await plan.getByRole('button', { name: 'Utwórz plan budowy' }).click();
  await expect(formularz(page)).toBeVisible();
}

async function plik(page: Page): Promise<{ tekst: string; dane: Zapisany }> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return { tekst, dane: JSON.parse(tekst) as Zapisany };
}

async function dodaj(page: Page, tekst: string, rodzaj?: string, data?: string) {
  const f = formularz(page);
  if (rodzaj) await f.getByLabel('Rodzaj wpisu').selectOption(rodzaj);
  if (data) await f.getByLabel('Data wpisu').fill(data);
  await f.getByLabel('Treść wpisu').fill(tekst);
  await f.getByRole('button', { name: 'Dodaj wpis' }).click();
  await expect(notatnik(page).getByText(tekst, { exact: true })).toBeVisible();
}

test('stałe zastrzeżenie: notatnik nie zastępuje dziennika budowy kierownika', async ({ page }) => {
  await otworz(page);
  await expect(notatnik(page).getByTestId('zastrzezenie-notatnika')).toContainText(
    'nie zastępuje dziennika budowy prowadzonego przez kierownika budowy',
  );
});

test('dodanie, edycja, usunięcie, cofnij i ponów — każde jedną operacją', async ({ page }) => {
  await otworz(page);
  await dodaj(page, 'Wylano ławy');
  expect((await plik(page)).dane.construction?.journal).toHaveLength(1);

  await wpisy(page)
    .first()
    .getByRole('button', { name: /^Edytuj wpis/ })
    .click();
  await expect(notatnik(page).getByRole('form', { name: 'Edycja wpisu notatnika' })).toBeVisible();
  await formularz(page).getByLabel('Treść wpisu').fill('Wylano ławy i płytę');
  await formularz(page).getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(wpisy(page)).toHaveCount(1);
  await expect(wpisy(page).first()).toContainText('Wylano ławy i płytę');

  await wpisy(page)
    .first()
    .getByRole('button', { name: /^Usuń wpis/ })
    .click();
  await expect(wpisy(page)).toHaveCount(0);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(wpisy(page)).toHaveCount(1);
  await page.getByRole('button', { name: /^Ponów/ }).click();
  await expect(wpisy(page)).toHaveCount(0);
});

test('filtr wpisów: rodzaj i zakres dat; lista od najnowszych', async ({ page }) => {
  await otworz(page);
  await dodaj(page, 'Stary wpis', 'note', '2026-01-10');
  await dodaj(page, 'Problem z wodą', 'problem', '2026-02-10');
  await dodaj(page, 'Decyzja o oknach', 'decision', '2026-03-10');
  await expect(wpisy(page).first()).toContainText('Decyzja o oknach');

  const filtr = notatnik(page).getByTestId('filtr-wpisow');
  await filtr.getByLabel('Filtr: rodzaj').selectOption('problem');
  await expect(wpisy(page)).toHaveCount(1);
  await expect(wpisy(page).first()).toContainText('Problem z wodą');

  await filtr.getByLabel('Filtr: rodzaj').selectOption('');
  await filtr.getByLabel('Filtr: od dnia').fill('2026-02-01');
  await filtr.getByLabel('Filtr: do dnia').fill('2026-02-28');
  await expect(wpisy(page)).toHaveCount(1);
  await filtr.getByLabel('Filtr: do dnia').fill('2025-01-01');
  await expect(notatnik(page).getByTestId('brak-wpisow')).toContainText(
    'Brak wpisów dla tego filtra',
  );
});

test('zdjęcie z pliku: miniatura, w pliku tylko id, przeładowanie, usuń + cofnij, zastępnik', async ({
  page,
}) => {
  await otworz(page);
  await formularz(page)
    .getByTestId('zdjecie-plik')
    .setInputFiles({ name: 'ława.png', mimeType: 'image/png', buffer: PNG });
  await expect(formularz(page).getByTestId('miniatura')).toBeVisible();
  await dodaj(page, 'Ławy ze zdjęciem');
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();

  const { tekst, dane } = await plik(page);
  const zdjecia = dane.construction?.journal[0]?.photos ?? [];
  expect(zdjecia).toHaveLength(1);
  expect(zdjecia[0]).toMatch(/^zdj-/);
  expect(tekst).not.toContain('data:');
  await expect(page.locator('main').getByRole('status')).toContainText('zdjęć');

  // Przeładowanie: autozapis i IndexedDB — wpis i miniatura są.
  await expect(page.getByText('Zapisano w przeglądarce')).toBeVisible();
  await page.reload();
  await expect(wpisy(page).first()).toContainText('Ławy ze zdjęciem');
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();

  // Usunięcie wpisu nie kasuje zdjęcia: po cofnięciu miniatura wraca.
  await wpisy(page)
    .first()
    .getByRole('button', { name: /^Usuń wpis/ })
    .click();
  await expect(wpisy(page)).toHaveCount(0);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();

  // Podgląd w pełnym rozmiarze.
  await wpisy(page).first().getByRole('button', { name: 'Powiększ zdjęcie' }).click();
  await expect(page.getByRole('dialog', { name: 'Podgląd zdjęcia' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Podgląd zdjęcia' })).toHaveCount(0);

  // Zdjęcie na innym urządzeniu: magazyn zdjęć pusty → zastępczy podpis.
  await page.evaluate(
    () =>
      new Promise<void>((ok) => {
        const r = indexedDB.deleteDatabase('planer-dzialki-zdjecia');
        r.onsuccess = r.onerror = r.onblocked = () => ok();
      }),
  );
  await page.reload();
  await expect(wpisy(page).first().getByTestId('zdjecie-brak')).toContainText(
    'Zdjęcie jest na innym urządzeniu',
  );
});

test('RODO: zapis pliku z kontaktem wykonawcy pokazuje ostrzeżenie', async ({ page }) => {
  await otworz(page);
  const plan = page.getByTestId('plan-budowy');
  await plan.getByLabel('Nazwa wykonawcy').fill('Ekipa Test');
  await plan.getByLabel('Kontakt (opcjonalnie)').fill('tel. 600 000 000');
  await plan.getByRole('button', { name: 'Dodaj wykonawcę' }).click();
  await plik(page);
  await expect(page.locator('main').getByRole('status')).toContainText('RODO');
});

test('offline: wpis dodaje się bez sieci', async ({ page, context }) => {
  await otworz(page);
  await context.setOffline(true);
  await dodaj(page, 'Wpis bez sieci');
  await expect(wpisy(page)).toHaveCount(1);
  await context.setOffline(false);
});

test('telefon: dodanie wpisu w ≤ 3 dotknięciach, cele dotyku ≥ 44 px', async ({
  page,
  isMobile,
}) => {
  await otworz(page);
  const f = formularz(page);
  const przyciski = [
    f.getByRole('button', { name: 'Dodaj wpis' }),
    f.getByRole('button', { name: 'Zrób zdjęcie' }),
  ];
  for (const p of przyciski) {
    const b = await p.boundingBox();
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  // 1. dotknięcie pola treści, 2. dotknięcie „Dodaj wpis” (domyślnie: dziś, bieżący etap, notatka).
  await f.getByLabel('Treść wpisu').click();
  await f.getByLabel('Treść wpisu').fill('Dotknięciowy wpis');
  await f.getByRole('button', { name: 'Dodaj wpis' }).click();
  await expect(wpisy(page)).toHaveCount(1);
  if (isMobile) {
    const b = await wpisy(page)
      .first()
      .getByRole('button', { name: /^Edytuj wpis/ })
      .boundingBox();
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});
