import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E21-05d (ADR-049 p. 6 i 12) — karta „Co teraz” na pierwszym ekranie: w „Prostym” zawsze przy domu
 * w projekcie, w „Pełnym” tylko gdy projekt ma stan list (`checks`), w „Ekspercie” nigdy. Odhaczenie
 * w karcie to jedna operacja, „Pokaż” prowadzi do punktu w panelu list, a dane list doczytują się
 * dopiero po pierwszym rysunku rzutu (i tylko, gdy karta jest potrzebna).
 */

const KLUCZ = 'planer-dzialki:funkcje';
const PROSTY = { v: 1, z: 'prosty', wyl: ['ceny'], p: 'prosty', zz: false };
const EKSPERT = { v: 1, z: 'ekspert', wyl: ['asystent', 'podpowiedzi'], p: 'ekspert', zz: true };
// Build e2e to paczki z `assets/`: kawałki danych list nazywają się jak etapy.
const DANE_LIST = /assets\/(finanse|dzialka-formalnosci|stan-zero|odbior)-[\w-]+\.js/;
const PLIK = 'tests/wzorcowe/listy-dom.planer.json';
// „Co teraz” (ADR-049 p. 12) bierze pierwszy etap procesu poniżej 100 %; etapy tylko list (np. finanse)
// dopiero po procesowych — dlatego na pustym projekcie to pierwszy etap procesu budowy.
const NAZWA_ETAPU = (
  JSON.parse(readFileSync('dane/budowa/listy/indeks.json', 'utf8')) as {
    etapy: { nazwa: string; rodzaj: string }[];
  }
).etapy.find((e) => e.rodzaj === 'proces')?.nazwa;

async function start(page: Page, pref?: unknown) {
  await page.clock.setFixedTime(new Date('2027-06-19T10:00:00'));
  if (pref !== undefined) {
    await page.addInitScript(
      ([klucz, p]) => {
        if (localStorage.getItem(klucz as string) === null)
          localStorage.setItem(klucz as string, JSON.stringify(p));
      },
      [KLUCZ, pref] as const,
    );
  }
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

const karta = (page: Page) => page.getByTestId('karta-co-teraz');
const cofnij = (page: Page) => page.getByRole('button', { name: 'Cofnij', exact: true });
const jakiesWydarzenie = async (page: Page) => {
  // Karta i spis doczytują się po pierwszym geście albo po czasie.
  await page.keyboard.press('Shift');
};

test('„Prosty” na projekcie z domem: karta z 3 punktami z jednego etapu; odhaczenie = jedna operacja i następny punkt', async ({
  page,
}) => {
  await start(page, PROSTY);
  await jakiesWydarzenie(page);
  await expect(karta(page)).toBeVisible();
  const wiersze = karta(page).getByRole('listitem');
  await expect(wiersze).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect(wiersze.nth(i)).toContainText(NAZWA_ETAPU ?? '');
  const tytuly = await wiersze.evaluateAll((l) =>
    l.map((e) => e.querySelector('input')?.getAttribute('aria-label') ?? ''),
  );
  await expect(cofnij(page)).toBeDisabled();

  await karta(page).getByRole('checkbox', { name: tytuly[0] }).click();
  await expect(cofnij(page)).toBeEnabled();
  await expect(karta(page).getByRole('checkbox', { name: tytuly[0] })).toHaveCount(0);
  await expect(wiersze).toHaveCount(3);
  await expect(karta(page).getByRole('checkbox', { name: tytuly[1] })).toBeVisible();

  // jedno „Cofnij” przywraca punkt, a historia wraca do pustej
  await cofnij(page).click();
  await expect(karta(page).getByRole('checkbox', { name: tytuly[0] })).toBeVisible();
  await expect(cofnij(page)).toBeDisabled();
});

test('„Pokaż” prowadzi do punktu w panelu list (zakładka, etap, fokus na kratce)', async ({
  page,
}) => {
  await start(page, PROSTY);
  await jakiesWydarzenie(page);
  const przycisk = karta(page)
    .getByRole('button', { name: /^Pokaż na liście/ })
    .first();
  await expect(przycisk).toBeVisible();
  const nazwa = (await przycisk.getAttribute('aria-label')) ?? '';
  const tytul = nazwa.replace('Pokaż na liście: ', '');
  await przycisk.click();
  await expect(page.getByRole('tab', { name: 'Listy kontrolne' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const kratka = page.getByTestId('listy-kontrolne').getByRole('checkbox', {
    name: tytul,
    exact: true,
  });
  await expect(kratka).toBeFocused();
});

test('klawiatura i role: kratka karty działa spacją, karta ma nazwę regionu', async ({ page }) => {
  await start(page, PROSTY);
  await jakiesWydarzenie(page);
  await expect(page.getByRole('region', { name: 'Co teraz — na dziś' })).toBeVisible();
  const kratka = karta(page).getByRole('checkbox').first();
  await kratka.focus();
  await page.keyboard.press('Space');
  await expect(cofnij(page)).toBeEnabled();
});

test('„Pełny” bez stanu list: brak karty; z `checks` w pliku: karta jest', async ({ page }) => {
  await start(page);
  await jakiesWydarzenie(page);
  await expect(page.getByTestId('karta-co-dalej')).toBeVisible();
  await expect(karta(page)).toHaveCount(0);
  await page.getByTestId('wybor-pliku').setInputFiles(PLIK);
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await expect(karta(page)).toBeVisible();
  expect(await karta(page).getByRole('listitem').count()).toBeLessThanOrEqual(3);
});

test('„Ekspert”: karty nie ma nawet przy projekcie z `checks`', async ({ page }) => {
  await start(page, EKSPERT);
  await page.getByTestId('wybor-pliku').setInputFiles(PLIK);
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await jakiesWydarzenie(page);
  await page.waitForTimeout(500);
  await expect(karta(page)).toHaveCount(0);
});

test('start: dane list nie są pobierane przed pierwszym rysunkiem rzutu ani bez karty', async ({
  page,
  browser,
}, testInfo) => {
  const zadania: { url: string; poRzucie: boolean }[] = [];
  let rzut = false;
  page.on('request', (r) => {
    if (DANE_LIST.test(r.url())) zadania.push({ url: r.url(), poRzucie: rzut });
  });
  await start(page, PROSTY);
  rzut = true;
  await jakiesWydarzenie(page);
  await expect(karta(page)).toBeVisible();
  expect(zadania.length).toBeGreaterThan(0);
  expect(zadania.filter((z) => !z.poRzucie)).toEqual([]);

  // „Pełny” bez `checks`: żadnych danych list
  // Czysty kontekst: bez preferencji „Prosty” z poprzedniej strony.
  const kontekst = await browser.newContext(testInfo.project.use);
  const inna = await kontekst.newPage();
  const bezKarty: string[] = [];
  inna.on('request', (r) => {
    if (DANE_LIST.test(r.url())) bezKarty.push(r.url());
  });
  await inna.goto('/');
  await expect(inna.getByTestId('dzialka')).toBeVisible();
  await inna.keyboard.press('Shift');
  await expect(inna.getByTestId('karta-co-dalej')).toBeVisible();
  await inna.waitForLoadState('networkidle');
  expect(bezKarty).toEqual([]);
  await kontekst.close();
});
