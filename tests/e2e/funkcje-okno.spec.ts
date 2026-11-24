import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka, otworzMenu } from './naglowek';

/*
 * E21-01b (ADR-049): okno „Ustawienia → Funkcje” — zestawy, przełączniki, „Własny”, trwałość po
 * przeładowaniu, brak wpisów historii, dostępność klawiaturą i brak poziomego przewijania.
 */

const KLUCZ = 'planer-dzialki:funkcje';
const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const CENY = wzor('ceny-dom.planer.json');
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

async function start(page: Page) {
  await page.addInitScript(
    (cennik) => {
      (window as unknown as Record<string, unknown>).__PLANER_KOSZTORYS__ = cennik;
    },
    { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'f.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(CENY),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function otworz(page: Page) {
  await klikNaglowka(page, 'Ustawienia');
  const okno = page.getByRole('dialog', { name: 'Ustawienia — funkcje' });
  await expect(okno).toBeVisible();
  return okno;
}

const preferencja = (page: Page) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as unknown, KLUCZ);

test('zestaw „Prosty” chowa ceny od razu, „Pełny” przywraca je z tymi samymi danymi; wybór trwa po przeładowaniu', async ({
  page,
}) => {
  await start(page);
  await expect(page.getByTestId('ceny-sklepy')).toBeVisible();
  const okno = await otworz(page);
  const cofnij = page.getByRole('button', { name: 'Cofnij', exact: true });
  const cofnijPrzed = await cofnij.isDisabled();

  await okno
    .getByRole('radiogroup', { name: 'Zestaw funkcji' })
    .getByRole('radio', { name: /Prosty/ })
    .click();
  await expect(page.getByTestId('ceny-sklepy')).toHaveCount(0);
  await expect(page.getByTestId('kosztorys')).toBeVisible();
  await expect(okno.getByRole('switch', { name: 'Ceny, sklepy i lista zakupów' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  expect(await preferencja(page)).toMatchObject({
    v: 1,
    f: 2,
    z: 'prosty',
    wyl: expect.arrayContaining(['ceny']),
    p: 'prosty',
  });

  await okno
    .getByRole('radiogroup', { name: 'Zestaw funkcji' })
    .getByRole('radio', { name: /Pełny/ })
    .click();
  await expect(page.getByTestId('ceny-sklepy')).toBeVisible();
  expect(await cofnij.isDisabled()).toBe(cofnijPrzed);

  await okno
    .getByRole('radiogroup', { name: 'Zestaw funkcji' })
    .getByRole('radio', { name: /Prosty/ })
    .click();
  await page.reload();
  expect(await preferencja(page)).toMatchObject({ z: 'prosty' });
  const okno2 = await otworz(page);
  await expect(
    okno2
      .getByRole('radiogroup', { name: 'Zestaw funkcji' })
      .getByRole('radio', { name: /Prosty/ }),
  ).toHaveAttribute('aria-checked', 'true');
});

test('„Ekspert” chowa asystenta i przyciski pomocy', async ({ page }) => {
  await start(page);
  await expect(page.getByRole('button', { name: 'Asystent — krok po kroku' })).toBeVisible();
  const okno = await otworz(page);
  await okno
    .getByRole('radiogroup', { name: 'Zestaw funkcji' })
    .getByRole('radio', { name: /Ekspert/ })
    .click();
  await expect(page.getByRole('button', { name: 'Asystent — krok po kroku' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Pomoc:/ })).toHaveCount(0);
  await expect(okno.getByRole('switch', { name: /Wymagaj zdjęcia/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('ręczna zmiana przełącznika daje „Własny”; wyłączenie kosztorysu wyłącza ceny z komunikatem', async ({
  page,
}) => {
  await start(page);
  const okno = await otworz(page);
  await okno.getByRole('switch', { name: 'Poradniki i słownik' }).click();
  await expect(okno.getByTestId('zestaw-wlasny')).toBeVisible();
  await expect(
    okno.getByRole('radiogroup', { name: 'Zestaw funkcji' }).getByRole('radio', { checked: true }),
  ).toHaveCount(0);

  await okno.getByRole('switch', { name: 'Kosztorys i wydatki' }).click();
  await expect(okno.getByRole('status')).toContainText('Wyłączono też Ceny');
  await expect(okno.getByRole('switch', { name: 'Ceny, sklepy i lista zakupów' })).toBeDisabled();
  await expect(okno).toContainText('W tym projekcie są dane');
  await expect(page.getByTestId('kosztorys')).toHaveCount(0);
  await expect(page.getByTestId('ceny-sklepy')).toHaveCount(0);

  await okno.getByRole('switch', { name: 'Kosztorys i wydatki' }).click();
  await expect(page.getByTestId('kosztorys')).toBeVisible();
  await okno.getByRole('button', { name: 'Przywróć domyślne (Pełny)' }).click();
  await expect(page.getByTestId('ceny-sklepy')).toBeVisible();
});

test('okno: Esc zamyka i oddaje fokus nagłówkowi, cele ≥ 44 px, brak poziomego przewijania', async ({
  page,
}) => {
  await start(page);
  const okno = await otworz(page);
  for (const el of await okno.getByRole('switch').all()) {
    const b = await el.boundingBox();
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(43.5);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);
  expect(await page.evaluate(() => !!document.activeElement?.closest('header'))).toBe(true);
  await otworzMenu(page);
});

/* E22-00b (ADR-051 p. 11): 11 nowych przełączników, zależności i zestawy wg tabeli, zapis z `f: 2`. */
const NOWE: [string, string][] = [
  ['Przerwy technologiczne', 'przerwy'],
  ['Finanse budowy (transze i kredyt)', 'finanse-budowy'],
  ['Zmiany zakresu (aneksy)', 'zmiany'],
  ['Protokoły prób i przypomnienia', 'protokoly'],
  ['Wpisy dla kierownika budowy', 'wpisy-kierownika'],
  ['Ciepło ścian i okien (współczynnik U)', 'energia'],
  ['Wskaźniki kosztów', 'wskazniki'],
  ['Raport postępu', 'raport-postepu'],
  ['Eksport do CAD (DXF)', 'eksport-cad'],
  ['Rysunek dla profesjonalisty', 'rysunek-pro'],
  ['Warianty projektu', 'warianty'],
];

test('nowe funkcje etapu 22: przełączniki z opisem, zestawy wg tabeli i zapis z f: 2', async ({
  page,
}) => {
  await start(page);
  const okno = await otworz(page);
  const zestaw = (nazwa: RegExp) =>
    okno.getByRole('radiogroup', { name: 'Zestaw funkcji' }).getByRole('radio', { name: nazwa });
  // E22-14f2: grupa „Dla kierownika budowy i fachowca” jest zwinięta w „Prostym” — otwieramy ją przed odczytem.
  const rozwin = async () => {
    const grupa = okno.getByTestId('grupa-dla-fachowca');
    if ((await grupa.getAttribute('open')) === null) await grupa.locator('summary').click();
  };
  const stany = async () => {
    await rozwin();
    return Object.fromEntries(
      await Promise.all(
        NOWE.map(async ([nazwa, id]) => [
          id,
          await okno.getByRole('switch', { name: nazwa, exact: true }).getAttribute('aria-checked'),
        ]),
      ),
    ) as Record<string, string>;
  };

  for (const [nazwa] of NOWE) {
    const przelacznik = okno.getByRole('switch', { name: nazwa, exact: true });
    await expect(przelacznik).toBeVisible();
    await expect(przelacznik).toHaveAccessibleDescription(/Pokazuje|Ukryje/);
  }

  await zestaw(/Prosty/).click();
  expect(await stany()).toEqual(
    Object.fromEntries(NOWE.map(([, id]) => [id, id === 'raport-postepu' ? 'true' : 'false'])),
  );
  expect(await preferencja(page)).toMatchObject({ v: 1, f: 2, z: 'prosty' });

  await zestaw(/Pełny/).click();
  expect(await stany()).toEqual(
    Object.fromEntries(NOWE.map(([, id]) => [id, id === 'energia' ? 'false' : 'true'])),
  );
  await zestaw(/Ekspert/).click();
  expect(Object.values(await stany()).every((v) => v === 'true')).toBe(true);
  expect(await preferencja(page)).toMatchObject({ v: 1, f: 2, z: 'ekspert' });

  // zależność: wyłączony kosztorys wyłącza finanse, zmiany i wskaźniki z komunikatem
  await zestaw(/Pełny/).click();
  await okno.getByRole('switch', { name: 'Kosztorys i wydatki' }).click();
  await expect(okno.getByRole('status')).toContainText('Finanse budowy (transze i kredyt)');
  for (const nazwa of [
    'Finanse budowy (transze i kredyt)',
    'Zmiany zakresu (aneksy)',
    'Wskaźniki kosztów',
  ]) {
    const przelacznik = okno.getByRole('switch', { name: nazwa, exact: true });
    await expect(przelacznik).toBeDisabled();
    await expect(przelacznik).toHaveAttribute('aria-checked', 'false');
  }
  await expect(okno).toContainText('Wymaga funkcji „Kosztorys i wydatki”');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
