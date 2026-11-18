import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E23-01a (ADR-050 p. 3): pierwszy ekran panelu — karta „Zacznij tutaj” (3 przyciski), stała karta
 * „Co dalej”, spis sekcji, „?” w linii nagłówka sekcji, schowek niżej, w trybie 3D panel zaczyna od sekcji
 * widoku. Desktop i telefon (projekty `desktop`, `telefon`).
 */

interface Wskazowka {
  id: string;
  tekst: string;
  priorytet: number;
}
const WSKAZOWKI = (
  JSON.parse(readFileSync('dane/scenariusze/co-dalej.json', 'utf8')) as { wskazowki: Wskazowka[] }
).wskazowki;

const karta = (page: Page) => page.locator('.karta-start');
const przyciskKarty = (page: Page, nazwa: string) =>
  karta(page).getByRole('button', { name: nazwa, exact: true });

async function start(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('panel')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dodaj obiekt' })).toBeVisible();
}

/** Pierwsza zmiana projektu: nowy obiekt z palety (jedna operacja). */
async function pierwszaZmiana(page: Page) {
  await page.getByRole('button', { name: 'Dodaj: garaż' }).click();
  await expect(page.getByTestId('panel-obiektu')).toBeVisible();
}

test.describe('karta „Zacznij tutaj”', () => {
  test('pierwszy start: karta w pierwszym ekranie panelu, bez przewijania, 3 duże przyciski', async ({
    page,
  }) => {
    await start(page);
    await expect(page.getByRole('heading', { name: 'Zacznij tutaj' })).toBeVisible();
    await expect(karta(page)).toContainText('To przykład — możesz go obejrzeć w 3D.');
    const okno = page.viewportSize();
    const ostatni = await przyciskKarty(page, 'Otwórz plik projektu').boundingBox();
    if (!okno || !ostatni) throw new Error('brak wymiarów');
    expect(ostatni.y + ostatni.height).toBeLessThanOrEqual(okno.height);
    // Karta jest na samej górze przewijanej treści panelu (nic nad nią).
    const przesuniecie = await page.evaluate(
      () => document.getElementById('panel-tresc')?.scrollTop ?? -1,
    );
    expect(przesuniecie).toBe(0);
    for (const nazwa of [
      'Poprowadź mnie (10 pytań)',
      'Mam numer działki',
      'Otwórz plik projektu',
    ]) {
      const b = await przyciskKarty(page, nazwa).boundingBox();
      expect(b?.height ?? 0, nazwa).toBeGreaterThanOrEqual(44);
    }
  });

  test('telefon 360 px: karta w pierwszym ekranie, bez poziomego przewijania', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await start(page);
    const ostatni = await przyciskKarty(page, 'Otwórz plik projektu').boundingBox();
    expect((ostatni?.y ?? 9999) + (ostatni?.height ?? 0)).toBeLessThanOrEqual(740);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
  });

  test('„Poprowadź mnie” otwiera asystenta', async ({ page }) => {
    await start(page);
    await przyciskKarty(page, 'Poprowadź mnie (10 pytań)').click();
    await expect(page.getByTestId('asystent')).toBeVisible();
  });

  test('„Mam numer działki” przenosi fokus do pola wyszukiwania działki', async ({ page }) => {
    await start(page);
    await przyciskKarty(page, 'Mam numer działki').click();
    await expect(page.locator('[aria-label="Znajdź działkę"] input:focus')).toBeVisible();
  });

  test('„Otwórz plik projektu” otwiera okno wyboru pliku', async ({ page }) => {
    await start(page);
    const [wybor] = await Promise.all([
      page.waitForEvent('filechooser'),
      przyciskKarty(page, 'Otwórz plik projektu').click(),
    ]);
    expect(wybor.isMultiple()).toBe(false);
  });

  test('po pierwszej zmianie karta znika, a po „Cofnij” do przykładu nie wraca', async ({
    page,
  }) => {
    await start(page);
    await expect(karta(page)).toBeVisible();
    await pierwszaZmiana(page);
    await expect(karta(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Cofnij', exact: true })).toBeDisabled();
    await expect(karta(page)).toHaveCount(0);
  });

  test('„Zamknij” chowa kartę i pamięta wybór po odświeżeniu (to urządzenie)', async ({ page }) => {
    await start(page);
    await karta(page).getByRole('button', { name: 'Zamknij kartę startową' }).click();
    await expect(karta(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dodaj obiekt' })).toBeVisible();
    await expect(karta(page)).toHaveCount(0);
  });

  test('projekt użytkownika z pustą historią (autozapis) po odświeżeniu — bez karty „To przykład”', async ({
    page,
  }) => {
    await start(page);
    await pierwszaZmiana(page);
    await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
    // Autozapis tej samej treści, ale z pustą historią (jak po „Wyczyść historię” albo po pliku bez historii).
    await page.evaluate(
      () =>
        new Promise<void>((ok, blad) => {
          const r = indexedDB.open('planer-dzialki');
          r.onerror = () => blad(r.error);
          r.onsuccess = () => {
            const baza = r.result;
            const t = baza.transaction('autozapis', 'readwrite');
            const magazyn = t.objectStore('autozapis');
            const g = magazyn.get('biezacy');
            g.onsuccess = () => {
              const wpis = g.result as { tekst: string };
              const projekt = JSON.parse(wpis.tekst) as { history: unknown[] };
              projekt.history = [];
              magazyn.put({ ...wpis, tekst: JSON.stringify(projekt) }, 'biezacy');
            };
            t.oncomplete = () => (baza.close(), ok());
            t.onerror = () => blad(t.error);
          };
        }),
    );
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dodaj obiekt' })).toBeVisible();
    await expect(karta(page)).toHaveCount(0);
    await expect(page.getByText('To przykład — możesz go obejrzeć w 3D.')).toHaveCount(0);
  });

  test('pamięć niedostępna: karta działa, a zamknięcie nie wywala aplikacji', async ({ page }) => {
    await page.addInitScript(() => {
      const blad = () => {
        throw new DOMException('zablokowane', 'SecurityError');
      };
      Storage.prototype.setItem = blad;
      Storage.prototype.getItem = blad;
    });
    await start(page);
    await karta(page).getByRole('button', { name: 'Zamknij kartę startową' }).click();
    await expect(karta(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Dodaj obiekt' })).toBeVisible();
  });
});

test.describe('„Co dalej”, spis sekcji i „?”', () => {
  test('karta „Co dalej” pokazuje wskazówki równe oczekiwanym z danych i tym z pomocy', async ({
    page,
  }) => {
    await start(page);
    const co = page.getByTestId('karta-co-dalej');
    // Z kartą startu nad sobą zaczyna zwinięta; rozwinięcie doczytuje treść.
    await expect(co).not.toHaveAttribute('open', '');
    await co.getByText('Co dalej', { exact: true }).click();
    const lista = co.locator('[data-wskazowka]');
    await expect(lista.first()).toBeVisible();
    const ids = await lista.evaluateAll((el) => el.map((e) => e.getAttribute('data-wskazowka')));
    expect(ids.length).toBeGreaterThanOrEqual(1);
    expect(ids.length).toBeLessThanOrEqual(3);
    // Projekt przykładowy: najpierw asystent, potem działka (jak w pomocy „Na start”).
    expect(ids.slice(0, 2)).toEqual(['zacznij-asystentem', 'wskaz-dzialke']);
    const dane = ids.map((id) => WSKAZOWKI.find((w) => w.id === id));
    expect(dane.every((w) => w !== undefined)).toBe(true);
    const priorytety = dane.map((w) => w?.priorytet ?? 0);
    expect(priorytety).toEqual([...priorytety].sort((a, b) => a - b));
    for (const w of dane) {
      await expect(co.locator(`[data-wskazowka="${w?.id}"]`)).toHaveText(w?.tekst ?? '');
    }
    // Te same wskazówki w pomocy „Na start”.
    await page.locator('button[data-pomoc="na-start"]').click();
    const wPomocy = page
      .getByRole('region', { name: 'Pomoc: Na start' })
      .getByTestId('co-dalej')
      .locator('[data-wskazowka]');
    await expect(wPomocy.first()).toBeVisible();
    expect(
      await wPomocy.evaluateAll((el) => el.map((e) => e.getAttribute('data-wskazowka'))),
    ).toEqual(ids);
  });

  test('po zamknięciu karty startu „Co dalej” jest rozwinięta od razu', async ({ page }) => {
    await start(page);
    await pierwszaZmiana(page);
    const co = page.getByTestId('karta-co-dalej');
    await expect(co).toHaveAttribute('open', '');
    await expect(co.locator('[data-wskazowka]').first()).toBeVisible();
  });

  test('spis sekcji: „Przepisy” przewija do sekcji i przenosi fokus na jej nagłówek', async ({
    page,
  }) => {
    await start(page);
    const spis = page.getByRole('navigation', { name: 'Spis sekcji panelu' });
    await expect(spis).toBeVisible();
    await spis.getByRole('button', { name: 'Przepisy', exact: true }).click();
    const naglowek = page.getByRole('heading', { name: 'Zgodność z przepisami' });
    await expect(naglowek).toBeFocused();
    await expect(naglowek).toBeInViewport();
  });

  test('spis sekcji: każdy wpis jest dostępny z klawiatury', async ({ page }) => {
    await start(page);
    const spis = page.getByRole('navigation', { name: 'Spis sekcji panelu' });
    await expect(spis).toBeVisible();
    for (const [nazwa, naglowek] of [
      ['Działka', 'Działka — wierzchołki i boki'],
      ['Dom', 'Dodaj obiekt'],
      ['Budowa i koszty', 'Plan budowy'],
    ]) {
      await spis.getByRole('button', { name: nazwa, exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: naglowek })).toBeFocused();
    }
  });

  test('„?” stoi w linii nagłówka sekcji (środek w pionie ± 4 px) i po prawej', async ({
    page,
  }) => {
    await start(page);
    for (const [panel, naglowek] of [
      ['dzialka', 'Działka — wierzchołki i boki'],
      ['paleta', 'Dodaj obiekt'],
    ]) {
      const n = await page.getByRole('heading', { name: naglowek }).boundingBox();
      const p = await page.locator(`button[data-pomoc="${panel}"]`).boundingBox();
      if (!n || !p) throw new Error(`brak nagłówka lub „?”: ${panel}`);
      expect(Math.abs(p.y + p.height / 2 - (n.y + n.height / 2)), panel).toBeLessThanOrEqual(4);
      expect(p.x, panel).toBeGreaterThan(n.x + n.width - 1);
    }
  });

  test('„?” otwarty: region pomocy pod nagłówkiem, Esc zamyka i oddaje fokus', async ({ page }) => {
    await start(page);
    const przycisk = page.locator('button[data-pomoc="paleta"]');
    await przycisk.click();
    const region = page.getByRole('region', { name: 'Pomoc: Dodaj obiekt' });
    await expect(region).toBeVisible();
    const r = await region.boundingBox();
    const p = await przycisk.boundingBox();
    expect((r?.y ?? 0) >= (p?.y ?? 0) + (p?.height ?? 0) - 1).toBe(true);
    await przycisk.focus();
    await page.keyboard.press('Escape');
    await expect(region).toHaveCount(0);
    await expect(przycisk).toBeFocused();
  });
});

test.describe('kolejność sekcji', () => {
  test('schowek jest niżej: pod listą obiektów, nie na górze panelu', async ({ page }) => {
    await start(page);
    const schowek = await page.getByRole('region', { name: 'Schowek i zaznaczanie' }).boundingBox();
    const palety = await page.getByRole('region', { name: 'Paleta obiektów' }).boundingBox();
    const dzialka = await page.getByTestId('dzialka').boundingBox();
    if (!schowek || !palety || !dzialka) throw new Error('brak sekcji');
    expect(schowek.y).toBeGreaterThan(palety.y);
    expect(schowek.y).toBeGreaterThan(dzialka.y);
  });

  test('tryb 3D: panel zaczyna od sekcji widoku, przed wierzchołkami działki', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('planer-dzialki:widok', '3d'));
    await start(page);
    const widok = await page.getByRole('region', { name: 'Widok 3D' }).boundingBox();
    const dzialka = await page.getByRole('region', { name: 'Działka', exact: true }).boundingBox();
    if (!widok || !dzialka) throw new Error('brak sekcji');
    expect(widok.y).toBeLessThan(dzialka.y);
  });
});
