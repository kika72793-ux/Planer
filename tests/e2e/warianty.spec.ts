import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E22-11b (ADR-051 p. 5) — warianty projektu w karcie „Projekt” (desktop + telefon): zapis, limit 10,
 * porównanie z ręcznym `porownanie-wariantow.oczekiwane.json`, przywrócenie po migawce
 * `przed-przywroceniem-wariantu` (i powrót z Historii wersji), pobranie pliku, „Usuń wszystkie dane”,
 * wyłączona funkcja `warianty` (warianty zostają w przeglądarce).
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const OCZEKIWANE = JSON.parse(wzor('porownanie-wariantow.oczekiwane.json')) as {
  wiersze: { klucz: string; biezacyTekst?: string; wariantTekst?: string; roznicaTekst: string }[];
};

async function otworzPlik(page: Page, nazwa: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: nazwa,
    mimeType: 'application/json',
    buffer: Buffer.from(wzor(nazwa)),
  });
  await expect(
    page
      .locator('main')
      .getByRole('status')
      .filter({ hasText: `Otwarto plik ${nazwa}` }),
  ).toBeVisible();
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
}

async function start(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

async function sekcja(page: Page): Promise<Locator> {
  const karta = page.getByTestId('karta-projektu');
  if ((await karta.getAttribute('open')) === null) await karta.locator('summary').click();
  const s = karta.getByTestId('sekcja-wariantow-projektu');
  await expect(s).toBeVisible();
  return s;
}

async function zapiszWariant(s: Locator, nazwa: string, notatka = '') {
  await s.getByLabel('Nazwa wariantu').fill(nazwa);
  await s.getByLabel('Co się zmieniło (notatka)').fill(notatka);
  await s.getByRole('button', { name: 'Zapisz jako wariant' }).click();
  await expect(s.getByTestId('wariant').filter({ hasText: nazwa })).toHaveCount(1);
}

const autozapis = (page: Page): Promise<unknown> =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const otwarcie = indexedDB.open('planer-dzialki');
        otwarcie.onerror = () => reject(otwarcie.error);
        otwarcie.onsuccess = () => {
          const odczyt = otwarcie.result
            .transaction('autozapis', 'readonly')
            .objectStore('autozapis')
            .get('biezacy');
          odczyt.onerror = () => reject(odczyt.error);
          odczyt.onsuccess = () => {
            otwarcie.result.close();
            resolve(JSON.parse((odczyt.result as { tekst: string }).tekst));
          };
        };
      }),
  );

/** Teksty wariantów zapisane w IndexedDB (klucze `wariant:<id>`), sparsowane. */
const zapisaneWarianty = (page: Page): Promise<{ indeks: number; teksty: unknown[] }> =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const otwarcie = indexedDB.open('planer-dzialki');
        otwarcie.onerror = () => reject(otwarcie.error);
        otwarcie.onsuccess = () => {
          const sklep = otwarcie.result
            .transaction('autozapis', 'readonly')
            .objectStore('autozapis');
          const klucze = sklep.getAllKeys();
          const wartosci = sklep.getAll();
          wartosci.onsuccess = () => {
            otwarcie.result.close();
            const ks = klucze.result as string[];
            const ws = wartosci.result as { tekst?: string; id?: string }[];
            const indeks = ws[ks.indexOf('warianty:indeks')] as unknown as unknown[] | undefined;
            resolve({
              indeks: indeks?.length ?? 0,
              teksty: ks
                .map((k, i) =>
                  k.startsWith('wariant:') ? JSON.parse(ws[i]?.tekst ?? 'null') : null,
                )
                .filter((x) => x !== null),
            });
          };
          wartosci.onerror = () => reject(wartosci.error);
        };
      }),
  );

const zapisanoPoZmianie = (page: Page) =>
  expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');

test('zapis → zmiana projektu → porównanie → pobranie → przywrócenie po migawce → powrót z historii', async ({
  page,
}) => {
  await start(page);
  await otworzPlik(page, 'dom-3-kondygnacje.planer.json');
  let s = await sekcja(page);
  await zapiszWariant(s, 'Trzy kondygnacje', 'Z piwnicą');
  const wiersz = s.getByTestId('wariant').filter({ hasText: 'Trzy kondygnacje' });
  await expect(wiersz).toContainText('Z piwnicą');
  await expect(s.getByTestId('warianty-licznik')).toHaveText('Warianty: 1 z 10');
  await expect(s.getByLabel('Nazwa wariantu')).toHaveValue('');

  // Wariant zapisany w przeglądarce jest projektem bez historii.
  await expect.poll(async () => (await zapisaneWarianty(page)).teksty.length).toBe(1);
  const wariantTekst = (await zapisaneWarianty(page)).teksty[0] as { history: unknown[] };
  expect(wariantTekst.history).toEqual([]);

  // Zmiana projektu na inny: porównanie wariantu z bieżącym wg ręcznego pliku.
  await otworzPlik(page, 'dom-pietrowy-pokoje-schody.planer.json');
  s = await sekcja(page);
  await s.getByRole('button', { name: 'Porównaj z bieżącym wariant „Trzy kondygnacje”' }).click();
  const tabela = s.getByTestId('porownanie-wariantu');
  await expect(tabela).toBeVisible();
  for (const o of OCZEKIWANE.wiersze) {
    const komorki = tabela.locator(`tr[data-klucz="${o.klucz}"] td`);
    await expect(komorki.nth(2), o.klucz).toHaveText(o.roznicaTekst);
    if (o.biezacyTekst) await expect(komorki.nth(0), o.klucz).toHaveText(o.biezacyTekst);
    if (o.wariantTekst) await expect(komorki.nth(1), o.klucz).toHaveText(o.wariantTekst);
  }
  // Kosztorys bez cen nie daje wiersza kosztu (zamiast „0,00 zł”).
  await expect(tabela.locator('tr[data-klucz="koszt"]')).toHaveCount(0);

  // Na telefonie (360 px) strona nie przewija się poziomo.
  const przewija = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(przewija).toBe(false);

  // Pobranie pliku wariantu = projekt wariantu.
  const pobranie = page.waitForEvent('download');
  await s.getByRole('button', { name: 'Pobierz jako plik wariant „Trzy kondygnacje”' }).click();
  const plik = await pobranie;
  // Nazwa wariantu w nazwie pliku (ADR-051 p. 5), bez spacji.
  expect(plik.suggestedFilename()).toMatch(/-Trzy_kondygnacje-\d{4}-\d{2}-\d{2}\.planer\.json$/);
  expect(JSON.parse(readFileSync((await plik.path()) ?? '', 'utf8'))).toEqual(wariantTekst);
  const zamknij = page.getByRole('button', { name: 'Zamknij', exact: true });
  if (await zamknij.isVisible()) await zamknij.click();

  // Przywrócenie: migawka, potem podmiana; projekt = wariant (bez historii).
  const przed = await autozapis(page);
  await s.getByRole('button', { name: 'Przywróć wariant „Trzy kondygnacje”' }).click();
  await expect(s.getByTestId('warianty-komunikat')).toContainText(
    'Przywrócono wariant „Trzy kondygnacje”. Poprzedni stan jest w historii wersji.',
  );
  await zapisanoPoZmianie(page);
  await expect.poll(() => autozapis(page)).toEqual(wariantTekst);

  // Historia wersji: migawka z etykietą; jej przywrócenie wraca do stanu sprzed.
  await klikNaglowka(page, 'Historia wersji');
  const historia = page.getByRole('region', { name: 'Historia wersji' });
  const migawka = historia
    .getByRole('listitem')
    .filter({ hasText: 'Przed przywróceniem wariantu' });
  await expect(migawka).toHaveCount(1);
  await migawka.getByRole('button', { name: 'Przywróć' }).click();
  await expect(
    page.locator('main').getByRole('status').filter({ hasText: 'Przywrócono wersję' }),
  ).toBeVisible();
  await expect.poll(() => autozapis(page)).toEqual(przed);
});

test('limit 10 wariantów: jedenasty odrzucony z komunikatem, po usunięciu można zapisać', async ({
  page,
}) => {
  await start(page);
  const s = await sekcja(page);
  for (let i = 1; i <= 10; i++) await zapiszWariant(s, `Wariant ${i}`);
  await expect(s.getByTestId('warianty-licznik')).toHaveText('Warianty: 10 z 10');
  await expect(s.getByTestId('warianty-blad')).toContainText('Masz już 10 wariantów');
  await s.getByLabel('Nazwa wariantu').fill('Jedenasty');
  await s.getByRole('button', { name: 'Zapisz jako wariant' }).click();
  await expect(s.getByTestId('warianty-blad')).toContainText('najwyżej 10 wariantów');
  await expect(s.getByTestId('wariant')).toHaveCount(10);
  expect((await zapisaneWarianty(page)).indeks).toBe(10);

  // Usunięcie wymaga potwierdzenia.
  await s.getByRole('button', { name: 'Usuń wariant „Wariant 3”' }).click();
  const okno = page.getByTestId('potwierdzenie');
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  await expect(s.getByTestId('wariant')).toHaveCount(10);
  await s.getByRole('button', { name: 'Usuń wariant „Wariant 3”' }).click();
  await page.getByTestId('potwierdzenie').getByRole('button', { name: 'Usuń wariant' }).click();
  await expect(s.getByTestId('wariant')).toHaveCount(9);
  await s.getByRole('button', { name: 'Zapisz jako wariant' }).click();
  await expect(s.getByTestId('wariant').filter({ hasText: 'Jedenasty' })).toHaveCount(1);
});

test('„Usuń wszystkie dane” usuwa też warianty', async ({ page }) => {
  await start(page);
  const s = await sekcja(page);
  await zapiszWariant(s, 'Do usunięcia');
  await expect.poll(async () => (await zapisaneWarianty(page)).indeks).toBe(1);

  await klikNaglowka(page, 'Skróty');
  await page.getByRole('button', { name: 'Usuń wszystkie dane z tej przeglądarki' }).click();
  const okno = page.getByTestId('usun-dane');
  await okno.getByTestId('usun-dane-slowo').fill('usuń');
  await okno.getByRole('button', { name: 'Usuń wszystkie dane', exact: true }).click();
  await expect(okno.getByTestId('usun-dane-wynik')).toContainText('zostały usunięte');
  await okno.getByTestId('usun-dane-przeladuj').click();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const s2 = await sekcja(page);
  await expect(s2.getByText('Brak zapisanych wariantów.')).toBeVisible();
  expect(await zapisaneWarianty(page)).toEqual({ indeks: 0, teksty: [] });
});

test('wyłączona funkcja „warianty”: brak sekcji, warianty zostają w przeglądarce', async ({
  page,
}) => {
  await start(page);
  const s = await sekcja(page);
  await zapiszWariant(s, 'Zostaje');
  await expect.poll(async () => (await zapisaneWarianty(page)).indeks).toBe(1);
  await page.evaluate(() =>
    localStorage.setItem(
      'planer-dzialki:funkcje',
      JSON.stringify({ v: 1, z: 'wlasny', p: 'pelny', f: 2, wyl: ['warianty'] }),
    ),
  );
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const karta = page.getByTestId('karta-projektu');
  await karta.locator('summary').click();
  await expect(karta.getByTestId('karta-projekt')).toBeVisible();
  await expect(karta.getByTestId('sekcja-wariantow-projektu')).toHaveCount(0);
  expect((await zapisaneWarianty(page)).indeks).toBe(1);
});

test('koszt planowany z kosztorysu w porównaniu (z cennikiem, funkcja „kosztorys” włączona)', async ({
  page,
}) => {
  await page.addInitScript(
    (cennik) => {
      (window as unknown as Record<string, unknown>).__PLANER_KOSZTORYS__ = cennik;
    },
    {
      cennik: JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json')) as unknown,
      zalozenia: {
        id: 'zalozenia-testowe',
        wersja: '0.1.0',
        zweryfikowane: false,
        uwaga: 'Założenia testowe.',
        lawaSzerokoscMm: 500,
        lawaWysokoscMm: 300,
        scianaFundamentowaGruboscMm: 250,
        scianaFundamentowaWysokoscMm: 600,
        gruboscScianBudynkowMm: 250,
      },
      warianty: JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json')) as unknown,
    },
  );
  await start(page);
  await otworzPlik(page, 'ceny-dom.planer.json');
  const s = await sekcja(page);
  await zapiszWariant(s, 'Z cenami');
  await otworzPlik(page, 'dom-pietrowy-pokoje-schody.planer.json');
  await s.getByRole('button', { name: 'Porównaj z bieżącym wariant „Z cenami”' }).click();
  const koszt = s.getByTestId('porownanie-wariantu').locator('tr[data-klucz="koszt"]');
  await expect(koszt).toHaveCount(1);
  await expect(koszt.locator('td').nth(1)).toContainText('zł');
  await expect(koszt.locator('td').nth(1)).not.toHaveText(/^0,00/);
});
