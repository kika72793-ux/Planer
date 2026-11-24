import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

// PRZYKŁADOWA odpowiedź zgodna z kontraktem /api/uldk (ADR-027) — nie z żywej usługi GUGiK.
const PRZYKLADOWA_DZIALKA = {
  ok: true,
  dzialka: {
    teryt: '146501_8.0101.12',
    geometriaWkt:
      'POLYGON((500000 400000,500020 400000,500020 400030,500000 400030,500000 400000))',
    srid: 2180,
    numer: '12',
    obreb: '0101',
    gmina: 'Przykładowa',
    powiat: 'przykładowy',
    wojewodztwo: 'mazowieckie',
  },
};

async function odpowiedz(page: Page, status: number, cialo: unknown, naglowki = {}) {
  await page.route('**/api/uldk**', (r) =>
    r.fulfill({
      status,
      contentType: 'application/json',
      headers: naglowki,
      body: JSON.stringify(cialo),
    }),
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('wyszukanie, podgląd, import, cofnij przywraca granicę', async ({ page }) => {
  await odpowiedz(page, 200, PRZYKLADOWA_DZIALKA);
  const poleprzed = await page.getByTestId('pole-dzialki').innerText();
  await page.getByLabel('Identyfikator działki').fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  const podglad = page.getByTestId('podglad-dzialki');
  await expect(podglad).toContainText('Działka 12');
  await expect(podglad).toContainText('Przykładowa');
  await expect(page.getByTestId('podglad-ksztaltu')).toBeVisible();
  await expect(page.getByTestId('podglad-pole')).toContainText('600');
  await page.getByRole('button', { name: 'Importuj granicę' }).click();
  await expect(page.getByText('Granica zaimportowana')).toBeVisible();
  await expect(page.getByTestId('pole-dzialki')).toContainText('600,00 m²');
  await expect(page.getByTestId('wierzcholek-4')).toBeVisible();
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByTestId('pole-dzialki')).toHaveText(poleprzed);
  await klikNaglowka(page, 'Historia wersji');
  await expect(page.getByRole('region', { name: 'Historia wersji' })).toContainText(
    'przed importem działki',
  );
});

test('tryb obręb + numer wysyła zapytanie nr', async ({ page }) => {
  let url = '';
  await page.route('**/api/uldk**', (r) => {
    url = r.request().url();
    return r.fulfill({ json: PRZYKLADOWA_DZIALKA });
  });
  await page.getByLabel('Obręb i numer').check();
  await page.getByLabel('Identyfikator obrębu').fill('146501_8.0101');
  await page.getByLabel('Numer działki').fill('12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByTestId('podglad-dzialki')).toBeVisible();
  expect(url).toContain('zapytanie=nr');
});

test('błędny format — komunikat z podpowiedzią, bez zapytania', async ({ page }) => {
  let wywolano = false;
  await page.route('**/api/uldk**', (r) => ((wywolano = true), r.abort()));
  await page.getByLabel('Identyfikator działki').fill('abc');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByRole('alert')).toContainText('Numer działki z wypisu');
  expect(wywolano).toBe(false);
});

test('503 — propozycja ręcznego rysowania', async ({ page }) => {
  await odpowiedz(page, 503, {
    ok: false,
    blad: { kod: 'usluga-niedostepna', komunikat: 'x' },
  });
  await page.getByLabel('Identyfikator działki').fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByRole('alert')).toContainText('narysuj granicę ręcznie');
  await page.getByRole('button', { name: 'Narysuj granicę ręcznie' }).click();
  await expect(page.getByRole('region', { name: 'Rysowanie granicy' })).toBeVisible();
});

test('429 — komunikat z czasem Retry-After', async ({ page }) => {
  await odpowiedz(
    page,
    429,
    { ok: false, blad: { kod: 'limit', komunikat: 'Zbyt wiele zapytań.' } },
    {
      'Retry-After': '30',
    },
  );
  await page.getByLabel('Identyfikator działki').fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByRole('alert')).toContainText('za 30 s');
});

test('400 z serwera — komunikat błędu', async ({ page }) => {
  await odpowiedz(page, 400, {
    ok: false,
    blad: { kod: 'niepoprawne-dane', komunikat: 'Niepoprawny identyfikator działki.' },
  });
  await page.getByLabel('Identyfikator działki').fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByRole('alert')).toContainText('Niepoprawny identyfikator działki.');
});

test('w trakcie wolnej odpowiedzi pola są zablokowane, podgląd pasuje do wpisu', async ({
  page,
}) => {
  await page.route('**/api/uldk**', async (r) => {
    await new Promise((ok) => setTimeout(ok, 800));
    await r.fulfill({ json: PRZYKLADOWA_DZIALKA }).catch(() => undefined);
  });
  await page.getByLabel('Identyfikator działki').fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByRole('region', { name: 'Znajdź działkę' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  await expect(page.getByLabel('Identyfikator działki')).toBeDisabled();
  await expect(page.getByRole('radio', { name: 'Obręb i numer' })).toBeDisabled();
  await expect(page.getByTestId('podglad-dzialki')).toBeVisible();
  await expect(page.getByTestId('podglad-dzialki')).toContainText('Działka 12');
});

test('błąd walidacji ustawia fokus na pierwszym błędnym polu', async ({ page }) => {
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await expect(page.getByLabel('Identyfikator działki')).toBeFocused();
  await expect(page.getByLabel('Identyfikator działki')).toHaveAccessibleDescription(
    /Niepoprawny identyfikator/,
  );
});

test.describe('kopia przed importem się nie udaje', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (wartosc: unknown, klucz?: IDBValidKey) {
        if (String(klucz).startsWith('migawk'))
          throw new DOMException('Brak miejsca', 'QuotaExceededError');
        return put.call(this, wartosc, klucz);
      };
    });
    await page.goto('/');
    await odpowiedz(page, 200, PRZYKLADOWA_DZIALKA);
    await page.getByLabel('Identyfikator działki').fill('146501_8.0101.12');
    await page.getByRole('button', { name: 'Szukaj' }).click();
    await expect(page.getByTestId('podglad-dzialki')).toBeVisible();
  });

  test('Anuluj — projekt bez zmian', async ({ page }) => {
    const przed = await page.getByTestId('pole-dzialki').innerText();
    await page.getByRole('button', { name: 'Importuj granicę' }).click();
    await page
      .getByRole('alertdialog', { name: 'Nie udało się zachować kopii projektu' })
      .getByRole('button', { name: 'Anuluj' })
      .click();
    await expect(page.getByTestId('pole-dzialki')).toHaveText(przed);
  });

  test('OK — import mimo braku kopii', async ({ page }) => {
    await page.getByRole('button', { name: 'Importuj granicę' }).click();
    await page
      .getByRole('alertdialog', { name: 'Nie udało się zachować kopii projektu' })
      .getByRole('button', { name: 'Kontynuuj bez kopii' })
      .click();
    await expect(page.getByTestId('pole-dzialki')).toContainText('600,00 m²');
  });
});
