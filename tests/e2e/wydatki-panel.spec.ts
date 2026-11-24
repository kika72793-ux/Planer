import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E17-03b — „Budżet i wydatki” na wzorcu `kosztorys-dom` (12 wydatków, ręczny plan dwóch etapów; cennik fikcyjny
 * wstrzyknięty w teście): sumy i wykres zgodne z `kosztorys-dom.budzet.json`, dodanie wydatku ze skanem
 * (miniatura po przeładowaniu, w pliku tylko id), usunięcie + cofnij, klawiatura, telefon.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const PROJEKT = wzor('kosztorys-dom.planer.json');
const CENNIK: unknown = JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json'));
const WARIANTY: unknown = JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json'));
const ZALOZENIA = {
  id: 'zalozenia-testowe',
  wersja: '0.1.0',
  zweryfikowane: false,
  uwaga: 'Założenia testowe.',
  lawaSzerokoscMm: 500,
  lawaWysokoscMm: 300,
  scianaFundamentowaGruboscMm: 250,
  scianaFundamentowaWysokoscMm: 600,
  gruboscScianBudynkowMm: 250,
};
const BUDZET = JSON.parse(wzor('kosztorys-dom.budzet.json')) as {
  etapy: { etap: string; planGr: number | null; wydatkiGr: number; odchylenieGr: number | null }[];
  razem: { planGr: number; wydatkiGr: number; odchylenieGr: number };
  oszczednosci: { etap: string; oszczednoscGr: number }[];
};
/** Najmniejszy poprawny PNG (1 × 1 px). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function otworz(page: Page) {
  await page.addInitScript(
    (d) => {
      (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
    },
    { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'kosztorys-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(PROJEKT),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await expect(sekcja(page)).toBeVisible();
}

const sekcja = (page: Page) => page.getByTestId('budzet-wydatki');
const formularz = (page: Page) => sekcja(page).getByTestId('formularz-wydatku');
const wydatki = (page: Page) => sekcja(page).getByTestId('wydatek');
const gr = async (l: Locator) => Number(await l.getAttribute('data-gr'));

async function plik(page: Page): Promise<{
  tekst: string;
  dane: { costs?: { expenses: { id: string; description: string; photos: string[] }[] } };
}> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  // Plik z wydatkami i skanami: najpierw potwierdzenie RODO.
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('wydatki');
  await okno.getByRole('button', { name: 'Zapisz plik' }).click();
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return { tekst, dane: JSON.parse(tekst) };
}

async function dodaj(page: Page, kwota: string, opis: string) {
  const f = formularz(page);
  await f.getByLabel('Kwota wydatku (zł)').fill(kwota);
  await f.getByLabel('Opis wydatku').fill(opis);
  await f.getByRole('button', { name: 'Dodaj wydatek' }).click();
  await expect(sekcja(page).getByText(opis, { exact: false }).first()).toBeVisible();
}

test('sumy, tabela i „Gdzie zaoszczędziłem” zgodne z budżetem wzorca', async ({ page }) => {
  await otworz(page);
  expect(await gr(sekcja(page).getByTestId('razem-budzet').locator('dd').nth(0))).toBe(
    BUDZET.razem.planGr,
  );
  expect(await gr(sekcja(page).getByTestId('wydatki-razem'))).toBe(BUDZET.razem.wydatkiGr);
  for (const e of BUDZET.etapy.filter((x) => x.planGr !== null || x.wydatkiGr !== 0)) {
    const w = sekcja(page).locator(`[data-testid="wiersz-budzetu"][data-etap="${e.etap}"]`);
    await expect(w, e.etap).toBeVisible();
    const komorki = w.locator('td[data-gr]');
    expect(await gr(komorki.nth(0)), `plan ${e.etap}`).toBe(e.planGr ?? 0);
    expect(await gr(komorki.nth(1)), `wydatki ${e.etap}`).toBe(e.wydatkiGr);
  }
  const oszczednosci = sekcja(page).getByTestId('oszczednosci').locator('li');
  await expect(oszczednosci).toHaveCount(BUDZET.oszczednosci.length);
  expect(await gr(oszczednosci.first())).toBe(BUDZET.oszczednosci[0]?.oszczednoscGr);
});

test('wykres: wysokości słupków = data-plan / data-wydatki (±1 px); przekroczenie nie tylko kolorem', async ({
  page,
}) => {
  await otworz(page);
  const wykres = sekcja(page).getByTestId('wykres-budzetu');
  await expect(wykres).toHaveAttribute('role', 'img');
  const maks = Number(await wykres.getAttribute('data-max-gr'));
  const wys = Number(await wykres.getAttribute('data-wysokosc-px'));
  const slupki = sekcja(page).getByTestId('slupek-etapu');
  expect(await slupki.count()).toBeGreaterThanOrEqual(5);
  for (const s of await slupki.all()) {
    const plan = await gr2(s.getByTestId('slupek-plan'), 'data-plan');
    const wyd = await gr2(s.getByTestId('slupek-wydatki'), 'data-wydatki');
    const hPlan = Number(await s.getByTestId('slupek-plan').getAttribute('height'));
    const hWyd = Number(await s.getByTestId('slupek-wydatki').getAttribute('height'));
    expect(Math.abs(hPlan - (plan / maks) * wys)).toBeLessThanOrEqual(1);
    expect(Math.abs(hWyd - (Math.max(wyd, 0) / maks) * wys)).toBeLessThanOrEqual(1);
  }
  // Przekroczenie (stan-zero: +859,57 zł): kreskowanie, tekst „+…” i słowo w tabeli.
  const zero = sekcja(page).locator('[data-testid="slupek-etapu"][data-etap="stan-zero"]');
  await expect(zero.getByTestId('slupek-przekroczenie')).toHaveCount(1);
  await expect(zero.locator('text', { hasText: '+859,57' })).toHaveCount(1);
  await expect(
    sekcja(page).locator('[data-testid="wiersz-budzetu"][data-etap="stan-zero"]'),
  ).toContainText('przekroczenie +859,57');
  // Odpowiednik dostępny: tabela opisuje wykres.
  await expect(
    sekcja(page).getByRole('table', { name: 'Budżet vs wydatki per etap' }),
  ).toBeVisible();
});

async function gr2(l: Locator, atrybut: string) {
  return Number(await l.getAttribute(atrybut));
}

test('wydatek ze skanem: miniatura, przeładowanie, w pliku tylko id; usuń + cofnij przywraca skan', async ({
  page,
}) => {
  await otworz(page);
  const przedRazem = await gr(sekcja(page).getByTestId('wydatki-razem'));
  await formularz(page)
    .getByTestId('skan-plik')
    .setInputFiles({ name: 'paragon.png', mimeType: 'image/png', buffer: PNG });
  await expect(formularz(page).getByTestId('miniatura')).toBeVisible();
  await dodaj(page, '123,45', 'Cement ze skanem');
  const w = wydatki(page).filter({ hasText: 'Cement ze skanem' });
  await expect(w.getByTestId('miniatura')).toBeVisible();
  await expect(w).toHaveAttribute('data-amount', '12345');
  expect(await gr(sekcja(page).getByTestId('wydatki-razem'))).toBe(przedRazem + 12345);

  const { tekst, dane } = await plik(page);
  const zapisany = dane.costs?.expenses.find((e) => e.description === 'Cement ze skanem');
  expect(zapisany?.photos).toHaveLength(1);
  expect(zapisany?.photos[0]).toMatch(/^zdj-/);
  expect(tekst).not.toContain('data:');

  // Przeładowanie: autozapis + IndexedDB — wydatek i miniatura są.
  await expect(page.getByText('Zapisano w przeglądarce')).toBeVisible();
  await page.reload();
  await expect(sekcja(page)).toBeVisible();
  const po = wydatki(page).filter({ hasText: 'Cement ze skanem' });
  await expect(po.getByTestId('miniatura')).toBeVisible();

  // Usuń + cofnij → skan wraca.
  await po.getByRole('button', { name: /^Usuń wydatek/ }).click();
  await expect(wydatki(page).filter({ hasText: 'Cement ze skanem' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(
    wydatki(page).filter({ hasText: 'Cement ze skanem' }).getByTestId('miniatura'),
  ).toBeVisible();
});

test('zdjęcie dokumentu z aparatu (capture): miniatura; plik HEIC → komunikat bez zmiany wydatku', async ({
  page,
}) => {
  await otworz(page);
  const aparat = formularz(page).getByTestId('skan-aparat');
  await expect(aparat).toHaveAttribute('capture', 'environment');
  await aparat.setInputFiles({ name: 'IMG_1.png', mimeType: 'image/png', buffer: PNG });
  await expect(formularz(page).getByTestId('miniatura')).toHaveCount(1);
  await aparat.setInputFiles({
    name: 'IMG_2.heic',
    mimeType: 'image/heic',
    buffer: Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0]),
  });
  await expect(formularz(page).getByRole('alert')).toHaveText(
    'Nie udało się odczytać zdjęcia. Ustaw w aparacie format JPEG albo wybierz inne zdjęcie.',
  );
  await expect(formularz(page).getByTestId('miniatura')).toHaveCount(1);
});

test('edycja wydatku to jedna operacja (jedno „Cofnij”)', async ({ page }) => {
  await otworz(page);
  await dodaj(page, '10', 'Do edycji');
  const w = wydatki(page).filter({ hasText: 'Do edycji' });
  await w.getByRole('button', { name: /^Edytuj wydatek/ }).click();
  await formularz(page).getByLabel('Kwota wydatku (zł)').fill('20');
  await formularz(page).getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(w).toHaveAttribute('data-amount', '2000');
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(w).toHaveAttribute('data-amount', '1000');
});

test('dodanie wydatku samą klawiaturą; filtr etapu', async ({ page }) => {
  await otworz(page);
  const f = formularz(page);
  await f.getByLabel('Kwota wydatku (zł)').focus();
  await page.keyboard.type('55,50');
  await page.keyboard.press('Tab'); // brutto / netto
  await page.keyboard.press('Tab'); // opis
  await expect(f.getByLabel('Opis wydatku')).toBeFocused();
  await page.keyboard.type('Wydatek z klawiatury');
  await page.keyboard.press('Enter');
  await expect(wydatki(page).filter({ hasText: 'Wydatek z klawiatury' })).toHaveCount(1);

  const filtr = sekcja(page).getByTestId('filtr-wydatkow');
  await filtr.getByLabel('Filtr: etap').selectOption('dach');
  await expect(wydatki(page).filter({ hasText: 'Wydatek z klawiatury' })).toHaveCount(0);
  expect(await wydatki(page).count()).toBeGreaterThan(0);
});

test('telefon: dodanie wydatku w ≤ 3 dotknięciach od otwarcia sekcji, cele ≥ 44 px', async ({
  page,
  isMobile,
}) => {
  await otworz(page);
  const f = formularz(page);
  for (const e of [
    f.getByRole('button', { name: 'Dodaj wydatek' }),
    f.getByRole('button', { name: 'Zrób zdjęcie dokumentu' }),
    f.getByLabel('Kwota wydatku (zł)'),
    f.getByLabel('Opis wydatku'),
  ]) {
    await e.scrollIntoViewIfNeeded();
    if (isMobile) expect((await e.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  // Domyślnie: dziś, bieżący etap, brutto. Dotknięcia: kwota, opis, „Dodaj wydatek”.
  let dotkniec = 0;
  const dotknij = async (l: Locator) => {
    dotkniec++;
    if (isMobile) await l.tap();
    else await l.click();
  };
  await dotknij(f.getByLabel('Kwota wydatku (zł)'));
  await page.keyboard.type('77');
  await dotknij(f.getByLabel('Opis wydatku'));
  await page.keyboard.type('Wydatek dotykowy');
  await dotknij(f.getByRole('button', { name: 'Dodaj wydatek' }));
  await expect(wydatki(page).filter({ hasText: 'Wydatek dotykowy' })).toHaveCount(1);
  expect(dotkniec).toBeLessThanOrEqual(3);
});

test('więcej niż 4 skany: komunikat i nadmiar nie jest zapisywany', async ({ page }) => {
  await otworz(page);
  const pliki = Array.from({ length: 5 }, (_, i) => ({
    name: `s${i}.png`,
    mimeType: 'image/png',
    buffer: PNG,
  }));
  await formularz(page).getByTestId('skan-plik').setInputFiles(pliki);
  await expect(formularz(page).getByRole('alert')).toContainText('najwyżej 4');
  await expect(formularz(page).getByTestId('miniatura')).toHaveCount(4);
});
