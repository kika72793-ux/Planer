import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ProjektSchemat } from '../../src/projekt/schemat';
import { klikNaglowka } from './naglowek';

/*
 * E23-10a (ADR-050 p. 10) — „Usuń wszystkie dane z tej przeglądarki” (desktop + telefon): ostrzeżenie,
 * kopia projektu, potwierdzenie słowem USUŃ; po usunięciu w IndexedDB, localStorage i caches nie
 * zostaje nic aplikacji, a po przeładowaniu wraca przykład z pustą Historią wersji.
 */
const poleX = (page: Page) => page.getByTestId('panel-obiektu').getByLabel('Położenie x');

async function przygotuj(page: Page) {
  await page.goto('/');
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await poleX(page).fill('3,00');
  await poleX(page).press('Enter');
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
  // Otwarcie pliku zakłada migawkę (Historia wersji niepusta) i zdjęcie stanu z preferencją.
  await page
    .getByTestId('wybor-pliku')
    .setInputFiles('tests/wzorcowe/stary-format-v0-metry.planer.json');
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.evaluate(async () => {
    localStorage.setItem('planer-dzialki:test', '1');
    await caches.open('planer-test-wersja');
    await caches.open('cudza-pamiec');
  });
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
}

async function otworzOkno(page: Page) {
  await klikNaglowka(page, 'Skróty');
  await page.getByRole('button', { name: 'Usuń wszystkie dane z tej przeglądarki' }).click();
  const okno = page.getByTestId('usun-dane');
  await expect(okno).toBeVisible();
  return okno;
}

/**
 * Stan pamięci aplikacji. `zRekordami`: liczy rekordy w bazach `planer-*` — tylko gdy żadna nie czeka na
 * usunięcie (usunięcie wstrzymane przez połączenia tej karty blokuje każde kolejne otwarcie do przeładowania).
 */
const stanPamieci = (page: Page, zRekordami = true) =>
  page.evaluate(async (liczRekordy) => {
    const bazy = ((await indexedDB.databases?.()) ?? []).map((b) => b.name ?? '');
    // Liczba rekordów w pozostałych bazach aplikacji (baza może zostać pusta do przeładowania).
    let rekordy = 0;
    for (const nazwa of liczRekordy ? bazy.filter((n) => n.startsWith('planer-')) : []) {
      const baza = await new Promise<IDBDatabase>((ok, blad) => {
        const z = indexedDB.open(nazwa);
        z.onsuccess = () => ok(z.result);
        z.onerror = () => blad(z.error);
      });
      const magazyny = [...baza.objectStoreNames];
      for (const m of magazyny) {
        rekordy += await new Promise<number>((ok) => {
          const r = baza.transaction(m).objectStore(m).count();
          r.onsuccess = () => ok(r.result);
        });
      }
      baza.close();
    }
    return {
      rekordy,
      klucze: Object.keys(localStorage).filter((k) => k.startsWith('planer-')),
      pamieci: await caches.keys(),
    };
  }, zRekordami);

test('Anuluj i brak słowa nie usuwają niczego', async ({ page }) => {
  await przygotuj(page);
  const okno = await otworzOkno(page);
  await expect(okno).toContainText('Tego nie da się cofnąć');
  const usun = okno.getByRole('button', { name: 'Usuń wszystkie dane', exact: true });
  await expect(usun).toBeDisabled();
  await okno.getByTestId('usun-dane-slowo').fill('usu');
  await expect(usun).toBeDisabled();
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  await expect(okno).toHaveCount(0);
  const stan = await stanPamieci(page);
  expect(stan.rekordy).toBeGreaterThan(0);
  expect(stan.klucze).toContain('planer-dzialki:test');
  expect(stan.pamieci).toContain('planer-test-wersja');
});

test('kopia przed usunięciem przechodzi schemat, potem nic nie zostaje, po przeładowaniu przykład', async ({
  page,
}) => {
  await przygotuj(page);
  const okno = await otworzOkno(page);
  const pobieranie = page.waitForEvent('download');
  await okno.getByRole('button', { name: 'Najpierw pobierz kopię projektu' }).click();
  const plik = await pobieranie;
  const kopia = JSON.parse(readFileSync((await plik.path()) ?? '', 'utf8')) as unknown;
  expect(ProjektSchemat.safeParse(kopia).success).toBe(true);

  await okno.getByTestId('usun-dane-slowo').fill('usuń');
  await okno.getByRole('button', { name: 'Usuń wszystkie dane', exact: true }).click();
  // Jedna karta: połączenia tej karty zamykają się na `versionchange`, więc bazy znikają od razu.
  await expect(okno.getByTestId('usun-dane-wynik')).toContainText('zostały usunięte');
  await expect(okno.getByTestId('usun-dane-wynik')).not.toContainText('dokończy się po zamknięciu');
  expect(await stanPamieci(page, false)).toEqual({
    rekordy: 0,
    klucze: [],
    pamieci: ['cudza-pamiec'],
  });

  await okno.getByTestId('usun-dane-przeladuj').click();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(poleX(page)).toHaveValue('5,40 m');
  await klikNaglowka(page, 'Historia wersji');
  await expect(
    page.getByRole('region', { name: 'Historia wersji' }).getByText('Brak zapisanych wersji.'),
  ).toBeVisible();
  // Po przeładowaniu usunięcie baz jest zakończone: w bazach aplikacji nie ma ani jednego rekordu.
  const po = await stanPamieci(page);
  expect(po.rekordy).toBe(0);
  expect(po.klucze.filter((k) => k !== 'planer-dzialki:widok')).toEqual([]);
  expect(po.pamieci).toEqual(['cudza-pamiec']);
});

test('okno prosi o zamknięcie innych kart; druga karta zatrzymuje autozapis i przeładowuje się, nic nie wraca', async ({
  browser,
}) => {
  const kontekst = await browser.newContext();
  const a = await kontekst.newPage();
  const b = await kontekst.newPage();
  try {
    await przygotuj(a);
    await b.goto('/');
    await expect(b.getByTestId('dzialka')).toBeVisible();
    await b.evaluate(() => ((window as unknown as { __karta: number }).__karta = 1));
    // Niezapisana jeszcze zmiana w drugiej karcie: bez zatrzymania autozapisu (także awaryjnego) wróciłaby.
    await b.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    await poleX(b).fill('2,00');
    await poleX(b).press('Enter');

    const okno = await otworzOkno(a);
    await expect(okno).toContainText('Zamknij inne karty z Planerem');
    await okno.getByTestId('usun-dane-slowo').fill('usuń');
    await okno.getByRole('button', { name: 'Usuń wszystkie dane', exact: true }).click();
    await expect(okno.getByTestId('usun-dane-wynik')).toBeVisible();

    // Druga karta przeładowała się (znacznik w pamięci strony zniknął).
    await expect
      .poll(() =>
        b.evaluate(() => (window as unknown as { __karta?: number }).__karta ?? 0).catch(() => 1),
      )
      .toBe(0);
    await expect(b.getByTestId('dzialka')).toBeVisible();
    await okno.getByTestId('usun-dane-przeladuj').click();
    for (const strona of [a, b]) {
      await expect(strona.getByTestId('dzialka')).toBeVisible();
      await strona.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
      await expect(poleX(strona)).toHaveValue('5,40 m');
    }
  } finally {
    await kontekst.close();
  }
});

test('okno „Skróty” pokazuje wersję aplikacji z package.json', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await klikNaglowka(page, 'Skróty');
  const wersja = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
  await expect(page.getByTestId('wersja-aplikacji')).toContainText(`wersja ${wersja}`);
});
