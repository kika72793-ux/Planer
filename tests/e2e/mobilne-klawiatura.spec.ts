import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klawiaturaEkranowa } from './dotyk';
import { klikNaglowka } from './naglowek';

/*
 * E20-01b (ADR-048) — klawiatura ekranowa nie zasłania pól (profile `telefon` i `tablet`). Klawiaturę
 * symulujemy pomocnikiem `klawiaturaEkranowa(page, 0,55)`: widok kurczy się do 55 % wysokości i dostaje
 * `resize` na `visualViewport` (tak jak w Chrome na Androidzie z `interactive-widget=resizes-content`).
 * Dla 10 pól: fokus → klawiatura → pole całe w widocznym obszarze i nieprzykryte (`elementFromPoint`),
 * stopka stanu ukryta; po zamknięciu klawiatury stopka wraca. Do tego: `inputmode` na polach liczbowych
 * i jedna operacja (historia +1) po wpisaniu wartości i Enterze.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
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
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

async function wczytaj(page: Page, plik: string) {
  await page.addInitScript(
    (d) => {
      (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
    },
    { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
  );
  await start(page);
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: plik,
    mimeType: 'application/json',
    buffer: Buffer.from(wzor(plik)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const zaznaczDom = async (page: Page) => {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(page.getByTestId('panel-obiektu')).toBeVisible();
};

interface Pole {
  nazwa: string;
  otworz: (page: Page) => Promise<Locator>;
}

const POLA: Pole[] = [
  {
    nazwa: 'długość boku działki',
    otworz: async (page) => {
      await start(page);
      return page.getByLabel(/^Bok 1–2/);
    },
  },
  {
    nazwa: 'współrzędna wierzchołka',
    otworz: async (page) => {
      await start(page);
      return page.getByLabel('Wierzchołek 2: x');
    },
  },
  {
    nazwa: 'długość ściany (szerokość budynku)',
    otworz: async (page) => {
      await start(page);
      await zaznaczDom(page);
      return page.getByTestId('panel-obiektu').getByLabel('Szerokość', { exact: true });
    },
  },
  {
    nazwa: 'wysokość kondygnacji',
    otworz: async (page) => {
      await start(page);
      await zaznaczDom(page);
      return page.getByTestId('panel-kondygnacji').getByLabel(/: wysokość w świetle$/);
    },
  },
  {
    nazwa: 'nazwa pomieszczenia',
    otworz: async (page) => {
      await wczytaj(page, 'pomieszczenia-prostokat-3-pokoje.planer.json');
      await page.getByTestId('pokoj').first().click();
      return page.getByTestId('panel-pomieszczen').getByLabel('Nazwa pomieszczenia');
    },
  },
  {
    nazwa: 'kwota wydatku',
    otworz: async (page) => {
      await wczytaj(page, 'ceny-dom.planer.json');
      return page.getByTestId('formularz-wydatku').getByLabel('Kwota wydatku (zł)');
    },
  },
  {
    nazwa: 'cena w sklepie',
    otworz: async (page) => {
      await wczytaj(page, 'ceny-dom.planer.json');
      const sekcja = page.getByTestId('notowania-pozycji');
      await sekcja
        .getByRole('combobox', { name: 'Pozycja lub materiał' })
        .selectOption('price-item:okna-dachowe-material');
      return sekcja.getByRole('form', { name: /^Nowe notowanie/ }).getByLabel(/^Kwota notowania/);
    },
  },
  {
    nazwa: 'tekst notatki',
    otworz: async (page) => {
      await start(page);
      await page
        .getByTestId('plan-budowy')
        .getByRole('button', { name: 'Utwórz plan budowy' })
        .click();
      return page.getByTestId('formularz-wpisu').getByLabel('Treść wpisu');
    },
  },
  {
    nazwa: 'wyszukiwanie poradników',
    otworz: async (page) => {
      await start(page);
      await klikNaglowka(page, 'Poradniki');
      const okno = page.getByRole('dialog', { name: 'Poradniki i słownik' });
      await expect(okno).toBeVisible();
      return okno.getByRole('searchbox');
    },
  },
  {
    nazwa: 'pole asystenta',
    otworz: async (page) => {
      await start(page);
      await page
        .getByRole('region', { name: 'Na start' })
        .getByRole('button', { name: 'Asystent — krok po kroku' })
        .click();
      return page.getByTestId('asystent').getByLabel('Identyfikator działki');
    },
  },
];

/** Pole całe w widocznym obszarze i to ono (albo jego potomek) leży pod środkiem. */
async function widoczneINieprzykryte(pole: Locator): Promise<boolean> {
  return pole.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const v = window.visualViewport;
    const wys = v ? v.height : window.innerHeight;
    if (r.top < 0 || r.bottom > wys + 0.5 || r.left < 0 || r.right > window.innerWidth + 0.5) {
      return false;
    }
    const wierzch = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return wierzch === el || (wierzch !== null && el.contains(wierzch));
  });
}

/** Dla każdego z 10 pól: klawiatura 55 % wysokości; `sufiks` trafia do tytułu testu. */
function testyPol(sufiks: string) {
  for (const p of POLA) {
    test(`pole „${p.nazwa}” nie jest zasłonięte, stopka znika i wraca${sufiks}`, async ({
      page,
    }) => {
      const pole = await p.otworz(page);
      await pole.scrollIntoViewIfNeeded();
      // Sam fokus i od razu klawiatura: obsługa doczytuje się leniwie, a wysokość odniesienia jest
      // śledzona od startu (index.html) — wysunięcie przed doczytaniem nie może przepaść (E20-07).
      await pole.focus();
      const stopka = page.locator('#root > * > footer');
      await expect(stopka).toBeVisible();

      await klawiaturaEkranowa(page, 0.55);
      // Chrome na Androidzie po wysunięciu klawiatury sam przewija pole w fokusie do widoku (w
      // najbliższym przewijanym przodku); zmiana rozmiaru okna w Playwrightcie tego nie robi. Dawniej
      // przewijał się za to cały dokument (E23-20: wystające `sr-only`), co ukrywało 3 px przycięcia.
      await pole.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(pole).toBeFocused();
      await expect(page.locator('html')).toHaveClass(/klawiatura/);
      await expect(stopka).toBeHidden();
      await expect.poll(() => widoczneINieprzykryte(pole)).toBe(true);

      await klawiaturaEkranowa(page, 1);
      await expect(page.locator('html')).not.toHaveClass(/klawiatura/);
      await expect(stopka).toBeVisible();
    });
  }
}

test.describe('klawiatura ekranowa — telefon poziomo', () => {
  test.beforeEach(({ browserName }, info) => {
    test.skip(browserName !== 'chromium' || info.project.name !== 'telefon', 'tylko telefon');
  });
  test.use({ viewport: { width: 780, height: 360 } });
  testyPol(' (telefon poziomo 780x360)');
});

test.describe('klawiatura ekranowa', () => {
  test.skip(
    ({ browserName, isMobile }) => !isMobile || browserName !== 'chromium',
    'klawiatura ekranowa (Chromium, urządzenie dotykowe)',
  );

  testyPol('');

  test('każde pole liczbowe ma inputmode, a pole długości także enterkeyhint', async ({ page }) => {
    await start(page);
    await zaznaczDom(page);
    const braki = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLInputElement>('input')]
        .filter((i) => i.type === 'number' || i.classList.contains('tabular-nums'))
        .filter((i) => !i.getAttribute('inputmode') || !i.getAttribute('enterkeyhint'))
        .map((i) => i.id),
    );
    expect(braki).toEqual([]);
    const x = page.getByTestId('panel-obiektu').getByLabel('Położenie x');
    await expect(x).toHaveAttribute('enterkeyhint', 'next');
    await expect(x).toHaveAttribute('inputmode', 'decimal');
  });

  test('wpisanie wartości i Enter to jedna operacja (historia +1); Enter w „x” idzie do „y”', async ({
    page,
  }) => {
    await start(page);
    await zaznaczDom(page);
    const cofnij = page.getByRole('button', { name: /^Cofnij/ });
    const panel = page.getByTestId('panel-obiektu');
    const x = panel.getByLabel('Położenie x');
    await expect(cofnij).toBeDisabled();
    await x.focus();
    await klawiaturaEkranowa(page, 0.55);
    await x.fill('7,00');
    await page.keyboard.press('Enter');
    await expect(panel.getByLabel('Położenie y')).toBeFocused();
    await expect(x).toHaveValue('7,00 m');
    await page.keyboard.press('Escape');
    await cofnij.click();
    await expect(x).not.toHaveValue('7,00 m');
    await expect(cofnij).toBeDisabled();
  });

  test('po Enterze „dalej” wyjście z następnego pola też zatwierdza wartość', async ({ page }) => {
    await start(page);
    await zaznaczDom(page);
    const panel = page.getByTestId('panel-obiektu');
    const x = panel.getByLabel('Położenie x');
    const y = panel.getByLabel('Położenie y');
    await x.focus();
    await x.fill('7,00');
    await page.keyboard.press('Enter');
    await expect(y).toBeFocused();
    await y.fill('3,00');
    await page.keyboard.press('Tab');
    await expect(y).not.toBeFocused();
    await expect(y).toHaveValue('3,00 m');
  });
});
