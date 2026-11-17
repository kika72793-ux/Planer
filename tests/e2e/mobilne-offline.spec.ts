import { expect, test, type Page } from '@playwright/test';

/*
 * E20-03c (ADR-048) — „Przygotuj do pracy bez sieci” (profile `telefon` i `tablet`). SW jak w
 * `offline.spec.ts`: w buildzie `--mode e2e` rejestruje się tylko po localStorage `planer-sw=1`.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
});

const PRZYCISK = /^Przygotuj do pracy bez sieci/;

async function otworzPomoc(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.getByRole('button', { name: 'Skróty' }).click();
  await expect(page.getByRole('region', { name: 'Skróty klawiaturowe' })).toBeVisible();
  return page.getByTestId('praca-offline');
}

async function bezHistorii(page: Page) {
  await expect(page.getByRole('button', { name: /^Cofnij/ })).toBeDisabled();
}

async function otworz3D(page: Page) {
  await page.getByRole('button', { name: '3D', exact: true }).click();
}

test('rozmiar z listy docache, postęp i stan; po „Przygotuj” offline działają 3D, PDF i poradnik', async ({
  page,
  context,
}) => {
  const pomoc = await otworzPomoc(page);
  const przycisk = pomoc.getByRole('button', { name: PRZYCISK });
  await expect(przycisk).toBeEnabled();
  await expect(przycisk).toHaveText(/\(ok\. \d+,\d MB\)/);
  const suma = await page.evaluate(
    () =>
      new Promise<number>((ok) => {
        navigator.serviceWorker.addEventListener('message', (e) => {
          if (e.data?.typ === 'DOCACHE_ROZMIAR') ok(e.data.suma);
        });
        navigator.serviceWorker.controller?.postMessage({ typ: 'DOCACHE_ROZMIAR' });
      }),
  );
  expect(await przycisk.innerText()).toContain(
    `${(suma / 1_048_576).toFixed(1).replace('.', ',')} MB`,
  );

  await przycisk.click();
  await expect(pomoc.getByRole('status')).toContainText('Gotowe', { timeout: 30_000 });
  await expect(pomoc.getByTestId('trwalosc')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('planer-docache-wybor'))).toBe('tak');
  await bezHistorii(page);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await otworz3D(page);
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await expect(page.getByTestId('widok-3d-blad')).toHaveCount(0);

  await page.getByRole('button', { name: '2D', exact: true }).click();
  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel).toBeVisible();
  const pobranie = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Pobierz PDF' }).click();
  expect((await pobranie).suggestedFilename()).toMatch(/\.pdf$/);
  await panel.getByRole('button', { name: 'Zamknij' }).click();

  await page.locator('header').getByRole('button', { name: 'Poradniki', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Poradniki i słownik' })).toBeVisible();
  await bezHistorii(page);
});

test('bez „Przygotuj” 3D offline daje dotychczasowy komunikat', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await otworz3D(page);
  await expect(page.getByTestId('widok-3d-blad')).toContainText('Nie udało się wczytać widoku 3D');
});

test('persist → false: komunikat o możliwym usunięciu danych', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, 'persist', { value: () => Promise.resolve(false) });
    Object.defineProperty(navigator.storage, 'persisted', { value: () => Promise.resolve(false) });
  });
  const pomoc = await otworzPomoc(page);
  await pomoc.getByRole('button', { name: PRZYCISK }).click();
  await expect(pomoc.getByTestId('trwalosc')).toHaveText(
    'Przeglądarka może usunąć dane przy braku miejsca.',
  );
});

test('persist → true: dane chronione przed usunięciem', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, 'persist', { value: () => Promise.resolve(true) });
    Object.defineProperty(navigator.storage, 'persisted', { value: () => Promise.resolve(false) });
  });
  const pomoc = await otworzPomoc(page);
  await pomoc.getByRole('button', { name: PRZYCISK }).click();
  await expect(pomoc.getByTestId('trwalosc')).toHaveText('Dane chronione przed usunięciem.');
  await expect(pomoc.getByRole('status')).toContainText('Gotowe', { timeout: 30_000 });
});

test('service worker nie odpowiada: po 10 s koniec oczekiwania z komunikatem', async ({ page }) => {
  test.setTimeout(60_000);
  const pomoc = await otworzPomoc(page);
  const przycisk = pomoc.getByRole('button', { name: PRZYCISK });
  await expect(przycisk).toBeEnabled();
  // Wiadomość do service workera ginie (jak przy ubitym procesie).
  await page.evaluate(() => {
    const c = navigator.serviceWorker.controller as ServiceWorker;
    c.postMessage = () => undefined;
  });
  await przycisk.click();
  await expect(pomoc.getByRole('progressbar')).toBeVisible();
  await expect(pomoc.getByRole('alert')).toContainText('nie odpowiedziała w ciągu 10 s', {
    timeout: 20_000,
  });
  await expect(pomoc.getByRole('progressbar')).toHaveCount(0);
  await expect(przycisk).toBeEnabled();
});
