import { expect, test, type Page } from '@playwright/test';

// Awarie IndexedDB symulowane w przeglądarce przed startem aplikacji (addInitScript).

/**
 * Pole „Położenie x” domu w panelu obiektu (E2-06). Zaznaczenie znika po odświeżeniu
 * i wczytaniu pliku, więc przed użyciem zaznaczamy dom z listy obiektów.
 */
async function poleX(page: Page) {
  const pole = page.getByTestId('panel-obiektu').getByLabel('Położenie x');
  if (!(await pole.isVisible())) await page.getByRole('button', { name: 'dom „dom-1”' }).click();
  return pole;
}

/** Wartość pola x — z ponawianiem, bo wczytanie projektu w tle zdejmuje zaznaczenie. */
async function oczekujX(page: Page, wartosc: string) {
  await expect(async () => {
    await expect(await poleX(page)).toHaveValue(wartosc, { timeout: 500 });
  }).toPass();
}

async function wpiszX(page: Page, tekst: string) {
  await (await poleX(page)).click();
  await (await poleX(page)).fill(tekst);
  await (await poleX(page)).press('Enter');
}

const PLIK_DEMO = 'tests/wzorcowe/demo-20x48.planer.json';

test.describe('kopia przed podmianą projektu się nie udaje (brak miejsca na migawki)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (wartosc: unknown, klucz?: IDBValidKey) {
        if (klucz === 'migawki') throw new DOMException('Brak miejsca', 'QuotaExceededError');
        return put.call(this, wartosc, klucz);
      };
    });
    await page.goto('/');
    await wpiszX(page, '3,00');
  });

  test('anulowanie pytania: projekt bez zmian', async ({ page }) => {
    page.once('dialog', (d) => {
      expect(d.message()).toContain('Nie udało się zachować kopii');
      void d.dismiss();
    });
    await page.getByTestId('wybor-pliku').setInputFiles(PLIK_DEMO);
    await page.waitForTimeout(300);
    await oczekujX(page, '3,00 m');
  });

  test('zgoda: projekt zastąpiony, bez obietnicy kopii', async ({ page }) => {
    page.once('dialog', (d) => void d.accept());
    await page.getByTestId('wybor-pliku').setInputFiles(PLIK_DEMO);
    await oczekujX(page, '5,40 m');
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
  await wpiszX(page, '4,00');
  await expect(page.locator('footer').getByRole('status')).toContainText('Autozapis wyłączony');
});

test('zmiana tuż przed przeładowaniem nie ginie (zapis przy zamykaniu strony)', async ({
  page,
}) => {
  await page.goto('/');
  await wpiszX(page, '4,00');
  await page.reload();
  await oczekujX(page, '4,00 m');
});
