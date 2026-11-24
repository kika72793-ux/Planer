import { expect, test, type Page } from '@playwright/test';

// Awarie IndexedDB symulowane w przeglądarce przed startem aplikacji (addInitScript).

/** Pole „Położenie x” domu w panelu zaznaczonego obiektu (E2-06). */
const poleX = (page: Page) => page.getByTestId('panel-obiektu').getByLabel('Położenie x');

/** Zaznacza dom z listy obiektów (zaznaczenie znika po odświeżeniu i wczytaniu projektu). */
async function zaznaczDom(page: Page) {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
}

/**
 * Po odświeżeniu, wczytaniu pliku albo przywróceniu wersji: ponownie zaznacza dom i sprawdza x.
 * Ponawianie (toPass), bo wczytanie kończy się w tle i dopiero wtedy zdejmuje zaznaczenie.
 * Tylko w tych miejscach — gdzie indziej zaznaczenie musi zostać (zwykłe asercje).
 */
async function poWczytaniuX(page: Page, wartosc: string) {
  await expect(async () => {
    if (!(await poleX(page).isVisible())) await zaznaczDom(page);
    await expect(poleX(page)).toHaveValue(wartosc, { timeout: 500 });
  }).toPass();
}

async function wpiszX(page: Page, tekst: string) {
  await poleX(page).click();
  await poleX(page).fill(tekst);
  await poleX(page).press('Enter');
}

const PLIK_DEMO = 'tests/wzorcowe/demo-20x48.planer.json';

test.describe('kopia przed podmianą projektu się nie udaje (brak miejsca na migawki)', () => {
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
    await zaznaczDom(page);
    await wpiszX(page, '3,00');
  });

  test('anulowanie pytania: projekt bez zmian', async ({ page }) => {
    await page.getByTestId('wybor-pliku').setInputFiles(PLIK_DEMO);
    const okno = page.getByRole('alertdialog', { name: 'Nie udało się zachować kopii projektu' });
    await expect(okno).toContainText('Nie udało się zachować kopii');
    await okno.getByRole('button', { name: 'Anuluj' }).click();
    await expect(okno).toHaveCount(0);
    await page.waitForTimeout(300);
    // Po zamknięciu okna fokus wraca do pola (edycja bez jednostki).
    await expect(poleX(page)).toHaveValue(/^3,00/);
  });

  test('zgoda: projekt zastąpiony, bez obietnicy kopii', async ({ page }) => {
    await page.getByTestId('wybor-pliku').setInputFiles(PLIK_DEMO);
    await page
      .getByRole('alertdialog', { name: 'Nie udało się zachować kopii projektu' })
      .getByRole('button', { name: 'Kontynuuj bez kopii' })
      .click();
    await poWczytaniuX(page, '5,40 m');
    const komunikat = page.locator('main').getByRole('status');
    await expect(komunikat).toContainText('Otwarto plik');
    await expect(komunikat).not.toContainText('historii wersji');
  });
});

test('nieudany odczyt pamięci na starcie: demo, komunikat i wyłączony autozapis', async ({
  page,
}) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.get = () => {
      throw new DOMException('Baza zablokowana', 'UnknownError');
    };
  });
  await page.goto('/');
  await expect(page.locator('main').getByRole('status')).toContainText('autozapis jest wyłączony');
  await expect(page.locator('footer').getByRole('status')).toContainText('Autozapis wyłączony');
  await zaznaczDom(page);
  await wpiszX(page, '4,00');
  await expect(page.locator('footer').getByRole('status')).toContainText('Autozapis wyłączony');
});

test('zmiana tuż przed przeładowaniem nie ginie (zapis przy zamykaniu strony)', async ({
  page,
}) => {
  await page.goto('/');
  await zaznaczDom(page);
  await wpiszX(page, '4,00');
  await page.reload();
  await poWczytaniuX(page, '4,00 m');
});
