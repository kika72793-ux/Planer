import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E23-05: trwałość danych (persist, przypomnienie o zapisie pliku) i granica błędu aplikacji.
 * Hak testowy renderu (`planer:blad-renderu`) i startu (`__PLANER_BLAD_STARTU__`) istnieje tylko
 * w buildzie `--mode e2e`.
 */

const DZIEN = 86_400_000;
const PLIK_DEMO = 'tests/wzorcowe/demo-20x48.planer.json';
const poleX = (page: Page) => page.getByTestId('panel-obiektu').getByLabel('Położenie x');
const stanPliku = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('planer-dzialki:zapis-pliku') ?? 'null'));

async function zaznaczDom(page: Page) {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
}

async function wpiszX(page: Page, tekst: string) {
  await poleX(page).click();
  await poleX(page).fill(tekst);
  await poleX(page).press('Enter');
}

/** Pierwsza edycja; wcześniej czeka, aż trwałość podpięła się pod magazyn (kawałek leniwy). */
async function edytuj(page: Page, x = '3,00') {
  await zaznaczDom(page);
  await wpiszX(page, x);
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
}

async function pobierz(page: Page, nazwaPrzycisku: string | RegExp) {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: nazwaPrzycisku }).click();
  const plik = await pobieranie;
  return {
    nazwa: plik.suggestedFilename(),
    tekst: readFileSync((await plik.path()) ?? '', 'utf8'),
  };
}

test.describe('trwały magazyn', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __persist: number };
      w.__persist = 0;
      navigator.storage.persist = async () => {
        w.__persist += 1;
        return true;
      };
    });
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    // Kawałek trwałości doczytuje się po starcie.
    await page.waitForLoadState('networkidle');
  });

  const wywolan = (page: Page) =>
    page.evaluate(() => (window as unknown as { __persist: number }).__persist);

  test('wczytanie pliku nie prosi o trwałość, pierwsza zmiana prosi raz', async ({ page }) => {
    expect(await wywolan(page)).toBe(0);
    await page.getByTestId('wybor-pliku').setInputFiles(PLIK_DEMO);
    await page.waitForTimeout(500);
    expect(await wywolan(page)).toBe(0);
    await edytuj(page, '3,00');
    await expect.poll(() => wywolan(page)).toBe(1);
    await wpiszX(page, '4,00');
    await page.waitForTimeout(300);
    expect(await wywolan(page)).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('planer-dzialki:trwalosc'))).toBe('tak');
  });
});

test.describe('przypomnienie o zapisie pliku', () => {
  const przypomnienie = (page: Page) => page.getByTestId('przypomnienie-zapisu');

  test.beforeEach(async ({ page }) => {
    // Ostatni zapis 8 dni temu, bez zmian od tej pory — dopiero edycja uruchamia przypomnienie.
    await page.addInitScript((osiemDni) => {
      if (!localStorage.getItem('planer-dzialki:zapis-pliku'))
        localStorage.setItem(
          'planer-dzialki:zapis-pliku',
          JSON.stringify({ zapis: Date.now() - osiemDni, zmiany: false }),
        );
    }, 8 * DZIEN);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
  });

  test('bez zmian — cisza; po zmianie pasek, „Zapisz plik” go chowa i zeruje', async ({ page }) => {
    await expect(przypomnienie(page)).toHaveCount(0);
    await edytuj(page);
    await expect(przypomnienie(page)).toBeVisible();
    await expect(przypomnienie(page)).toContainText('od 8 dni');
    await przypomnienie(page).getByRole('button', { name: 'Zapisz plik' }).click();
    const zamknij = page.getByTestId('po-zapisie').getByRole('button', { name: 'Zamknij' });
    if (await zamknij.isVisible().catch(() => false)) await zamknij.click();
    await expect(przypomnienie(page)).toHaveCount(0);
    expect(await stanPliku(page)).toMatchObject({ zmiany: false });
    expect((await stanPliku(page)).zapis).toBeGreaterThan(Date.now() - 60_000);
    await page.reload();
    await edytuj(page, '4,00');
    await expect(przypomnienie(page)).toHaveCount(0);
  });

  test('„Przypomnij później” chowa na 7 dni, także po odświeżeniu', async ({ page }) => {
    await edytuj(page);
    await przypomnienie(page).getByRole('button', { name: 'Przypomnij później' }).click();
    await expect(przypomnienie(page)).toHaveCount(0);
    const stan = await stanPliku(page);
    expect(stan.odlozone).toBeGreaterThan(Date.now() + 6 * DZIEN);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await edytuj(page, '4,00');
    await expect(przypomnienie(page)).toHaveCount(0);
  });

  test('przycisk pasku ma co najmniej 44 px i pasek mieści się w oknie', async ({ page }) => {
    await edytuj(page);
    const pasek = await przypomnienie(page).boundingBox();
    const okno = page.viewportSize();
    expect(pasek && okno && pasek.x >= 0 && pasek.x + pasek.width <= okno.width).toBe(true);
    for (const nazwa of ['Zapisz plik', 'Przypomnij później']) {
      const b = await przypomnienie(page).getByRole('button', { name: nazwa }).boundingBox();
      expect(b?.height).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('granica błędu aplikacji', () => {
  test('wyjątek w renderze: ekran z kopią projektu równą zapisowi i „Odśwież”', async ({
    page,
  }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await edytuj(page, '3,00');
    const pobieranieWzorca = page.waitForEvent('download');
    await klikNaglowka(page, 'Zapisz plik');
    const wzorzec = readFileSync((await (await pobieranieWzorca).path()) ?? '', 'utf8');
    const poZapisie = page.getByTestId('po-zapisie');
    if (await poZapisie.isVisible().catch(() => false))
      await poZapisie.getByRole('button', { name: 'Zamknij' }).click();

    await page.evaluate(() => window.dispatchEvent(new Event('planer:blad-renderu')));
    const ekran = page.getByTestId('granica-bledu');
    await expect(ekran).toBeVisible();
    await expect(ekran).toContainText('Twój projekt jest zapisany w tej przeglądarce');
    const kopia = await pobierz(page, 'Pobierz kopię projektu');
    expect(kopia.nazwa).toMatch(/^dzialka-projekt-\d{4}-\d{2}-\d{2}\.planer\.json$/);
    expect(kopia.tekst).toBe(wzorzec);
    const projekt = JSON.parse(kopia.tekst);
    expect(projekt.schemaVersion).toBe(19);
    expect(projekt.objects[0].pos).toEqual([3000, 12000]);

    await page.getByRole('button', { name: 'Odśwież' }).click();
    await zaznaczDom(page);
    await expect(poleX(page)).toHaveValue('3,00 m');
  });

  test('kopia przechodzi wczytanie pliku i daje ten sam projekt', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await edytuj(page, '3,00');
    await page.evaluate(() => window.dispatchEvent(new Event('planer:blad-renderu')));
    const kopia = await pobierz(page, 'Pobierz kopię projektu');
    const sciezka = test.info().outputPath('kopia.planer.json');
    writeFileSync(sciezka, kopia.tekst);
    await page.getByRole('button', { name: 'Odśwież' }).click();
    await page.getByTestId('wybor-pliku').setInputFiles(sciezka);
    await expect(page.locator('main').getByRole('status').first()).toContainText('Otwarto plik');
    await zaznaczDom(page);
    await expect(poleX(page)).toHaveValue('3,00 m');
  });

  test('błąd startu przy uszkodzonym autozapisie: kopia z surowego tekstu', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await edytuj(page, '3,00');
    const USZKODZONY = '{"schemaVersion":17,"units":"mm","site":{"boundary":[[0,0],[1';
    await page.evaluate(async (tekst) => {
      const db = await new Promise<IDBDatabase>((ok, blad) => {
        const r = indexedDB.open('planer-dzialki');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => blad(r.error);
      });
      await new Promise<void>((ok, blad) => {
        const t = db.transaction('autozapis', 'readwrite');
        t.objectStore('autozapis').put({ zapisano: new Date().toISOString(), tekst }, 'biezacy');
        t.oncomplete = () => ok();
        t.onerror = () => blad(t.error);
      });
      db.close();
    }, USZKODZONY);
    await page.addInitScript(() => {
      (window as unknown as { __PLANER_BLAD_STARTU__: boolean }).__PLANER_BLAD_STARTU__ = true;
    });
    await page.reload();
    await expect(page.getByTestId('granica-bledu')).toBeVisible();
    const kopia = await pobierz(page, 'Pobierz kopię projektu');
    expect(kopia.tekst).toBe(USZKODZONY);
  });
});

test.describe('bez JavaScriptu', () => {
  test.use({ javaScriptEnabled: false });
  test('treść <noscript> po polsku', async ({ page }) => {
    await page.goto('/');
    // Playwright pomija tekst w <noscript> w getByText — sięgamy po element.
    const tresc = page.locator('noscript p');
    await expect(tresc).toBeVisible();
    await expect(tresc).toContainText('Planer Działki wymaga włączonego JavaScriptu');
  });
});
