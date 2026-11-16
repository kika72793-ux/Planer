import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/*
 * E18-01e — sekcja „Ceny i sklepy” w panelu „Kosztorys” na wzorcu `ceny-dom` z cennikiem FIKCYJNYM
 * (wstrzykniętym przez `window.__PLANER_KOSZTORYS__`, tylko w trybie e2e): dodanie sklepu i notowania
 * „12,34” przeżywa przeładowanie, „Użyj w kosztorysie” zmienia wiersz i sumę (jedno „Cofnij” przywraca),
 * usunięcie sklepu z potwierdzeniem i cofnięcie, wykres historii, brak żądań poza naszą domeną,
 * klawiatura, cele dotyku, kontrast i wyłącznik `CENY_WLACZONE`.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const PROJEKT = wzor('ceny-dom.planer.json');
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
const BAZA = (
  JSON.parse(PROJEKT) as { costs: { quotes: { shopId: string; target: { id: string } }[] } }
).costs;
const OKNA = BAZA.quotes.filter((n) => n.target.id === 'okna-material');
const SKLEP_A = 'Sklep A (fikcyjny)';

const panel = (page: Page) => page.getByTestId('kosztorys');
const sekcja = (page: Page) => page.getByTestId('ceny-sklepy');
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ });
const gr = async (l: Locator) => Number(await l.getAttribute('data-gr'));

async function otworz(
  page: Page,
  baseURL: string | undefined,
  wylacz = false,
  projekt: string = PROJEKT,
) {
  const obce: string[] = [];
  const wlasny = new URL(baseURL ?? 'http://localhost').origin;
  await page.route('**/*', (r) => {
    const url = r.request().url();
    if (/^(data|blob|about):/.test(url) || new URL(url).origin === wlasny) return r.continue();
    obce.push(url);
    return r.abort();
  });
  await page.addInitScript(
    (d) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_KOSZTORYS__ = d.podmiana;
      if (d.wylacz) w.__PLANER_CENY_WLACZONE__ = false;
    },
    { podmiana: { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY }, wylacz },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'ceny-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(projekt),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  return obce;
}

async function otworzWiersz(page: Page, itemId: string): Promise<Locator> {
  await expect(panel(page).getByTestId('suma-brutto')).toBeVisible();
  const wiersz = panel(page)
    .locator(`[data-testid="wiersz-kosztorysu"][data-klucz$="|${itemId}"]`)
    .first();
  if ((await wiersz.count()) === 0) {
    const etapy = panel(page).getByRole('list', { name: 'Etapy kosztorysu' }).locator('> li');
    const ile = await etapy.count();
    for (let i = 0; i < ile; i++) {
      const przycisk = etapy.nth(i).getByRole('button').first();
      if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
    }
  }
  await wiersz.scrollIntoViewIfNeeded();
  await expect(wiersz).toBeVisible();
  return wiersz;
}

const notowania = (page: Page) => sekcja(page).getByTestId('notowania-pozycji');

async function wybierzCel(page: Page, cel: string) {
  const wybor = notowania(page).getByRole('combobox', { name: 'Pozycja lub materiał' });
  await expect(wybor).toBeVisible();
  await wybor.selectOption(cel);
}

test('dodanie sklepu i notowania „12,34” przeżywa przeładowanie; żadnych żądań poza naszą domeną', async ({
  page,
  baseURL,
}) => {
  const obce = await otworz(page, baseURL);
  await expect(sekcja(page).getByRole('heading', { name: 'Ceny i sklepy' })).toBeVisible();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(4);

  const nazwa = sekcja(page).getByLabel('Nazwa sklepu');
  await nazwa.focus();
  await nazwa.fill('Sklep testowy');
  await sekcja(page).getByRole('button', { name: 'Dodaj sklep' }).click();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(5);

  await wybierzCel(page, 'price-item:okna-dachowe-material');
  const forma = notowania(page).getByRole('form', { name: /^Nowe notowanie/ });
  await forma.getByLabel(/^Sklep notowania/).selectOption({ label: 'Sklep testowy' });
  const kwota = forma.getByLabel(/^Kwota notowania/);
  await kwota.focus();
  await kwota.fill('12,34');
  await forma.getByRole('button', { name: 'Dodaj notowanie' }).click();
  const aktualne = notowania(page).getByTestId('notowanie-aktualne');
  await expect(aktualne).toHaveCount(1);
  await expect(aktualne.locator('[data-gr="1234"]')).toContainText('12,34');
  await expect(aktualne).toContainText('Sklep testowy');
  // Data domyślnie dziś, więc plakietka „może być nieaktualna” się nie pojawia.
  await expect(aktualne.getByTestId('plakietka-nieaktualna')).toHaveCount(0);

  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
  await page.reload();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(5);
  await wybierzCel(page, 'price-item:okna-dachowe-material');
  await expect(notowania(page).getByTestId('notowanie-aktualne')).toContainText('Sklep testowy');
  await expect(
    notowania(page).getByTestId('notowanie-aktualne').locator('[data-gr="1234"]'),
  ).toBeVisible();
  expect(obce).toEqual([]);
});

test('„Użyj w kosztorysie” zmienia wiersz i sumę, plakietka pokazuje sklep, jedno „Cofnij” przywraca', async ({
  page,
  baseURL,
}) => {
  await otworz(page, baseURL);
  const wiersz = await otworzWiersz(page, 'okna-material');
  const ilosc = Number(/\d+/.exec(await wiersz.getByTestId('ilosc-pozycji').innerText())?.[0]);
  const wszystkie = panel(page).locator(
    '[data-testid="wiersz-kosztorysu"][data-klucz$="|okna-material"]',
  );
  const sumaWierszy = async () => {
    let razem = 0;
    for (const w of await wszystkie.all()) razem += await gr(w.locator('strong[data-gr]'));
    return razem;
  };
  const wierszPrzed = await gr(wiersz.locator('strong[data-gr]'));
  const wierszyPrzed = await sumaWierszy();
  const sumaPrzed = await gr(panel(page).getByTestId('suma-brutto'));
  const cenaPrzed = await gr(wiersz.getByTestId('cena-jednostkowa'));

  const przycisk = wiersz.getByRole('button', { name: /^Ceny w sklepach \(\d+\)/ });
  await expect(przycisk).toContainText(`(${String(OKNA.length)})`);
  await expect(przycisk).toHaveAttribute('aria-expanded', 'false');
  await przycisk.click();
  await expect(przycisk).toHaveAttribute('aria-expanded', 'true');

  const sklepA = wiersz.locator('[data-testid="notowanie-aktualne"][data-sklep="sklep-a"]');
  // Najnowsze w sklepie A: data malejąco, potem id (notow-005 przed notow-006 z tą samą datą).
  await expect(sklepA.locator('[data-gr="91000"]')).toBeVisible();
  await expect(sklepA.getByTestId('plakietka-nieaktualna')).toHaveText('może być nieaktualna');
  await sklepA.getByRole('button', { name: /^Użyj w kosztorysie/ }).click();

  await expect(wiersz.getByTestId('cena-jednostkowa')).toHaveAttribute('data-gr', '91000');
  await expect(wiersz.getByTestId('plakietka-ceny')).toContainText(SKLEP_A);
  const wierszPo = await gr(wiersz.locator('strong[data-gr]'));
  expect(wierszPo).toBe(91000 * ilosc);
  const sumaPo = await gr(panel(page).getByTestId('suma-brutto'));
  // Nadpisanie dotyczy pozycji cennika, więc zmienia wszystkie wiersze z tym materiałem (parter i piętro).
  expect(sumaPo - sumaPrzed).toBe((await sumaWierszy()) - wierszyPrzed);

  await cofnij(page).click();
  await expect(wiersz.getByTestId('cena-jednostkowa')).toHaveAttribute(
    'data-gr',
    String(cenaPrzed),
  );
  expect(await gr(panel(page).getByTestId('suma-brutto'))).toBe(sumaPrzed);
  expect(await gr(wiersz.locator('strong[data-gr]'))).toBe(wierszPrzed);
});

test('usunięcie sklepu pyta „usunie N notowań”, Cofnij przywraca notowania', async ({
  page,
  baseURL,
}) => {
  await otworz(page, baseURL);
  const wSklepieA = BAZA.quotes.filter((n) => n.shopId === 'sklep-a').length;
  const wiersz = sekcja(page).locator('[data-testid="sklep"][data-sklep="sklep-a"]');
  await expect(wiersz).toContainText(`notowań: ${String(wSklepieA)}`);
  await wiersz.getByRole('button', { name: `Usuń sklep ${SKLEP_A}` }).click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText(`To usunie ${String(wSklepieA)} notowań`);
  // Anuluj nic nie zmienia.
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(4);
  await wiersz.getByRole('button', { name: `Usuń sklep ${SKLEP_A}` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Usuń sklep' }).click();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(3);

  await cofnij(page).click();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(4);
  await expect(wiersz).toContainText(`notowań: ${String(wSklepieA)}`);
});

test('historia: tyle punktów wykresu co notowań, wysokości zgodne z data-gr (±1 px), tabela i usuwanie', async ({
  page,
  baseURL,
}) => {
  await otworz(page, baseURL);
  await wybierzCel(page, 'price-item:okna-material');
  const wykres = notowania(page).getByTestId('wykres-cen');
  await expect(wykres).toBeVisible();
  const punkty = wykres.getByTestId('punkt-wykresu');
  await expect(punkty).toHaveCount(OKNA.length);
  await expect(notowania(page).getByTestId('wiersz-historii')).toHaveCount(OKNA.length);
  const maks = Number(await wykres.getAttribute('data-max-gr'));
  const wysokosc = Number(await wykres.getAttribute('data-wysokosc-px'));
  const dolna = Number(await wykres.getAttribute('data-dolna-px'));
  for (let i = 0; i < OKNA.length; i++) {
    const p = punkty.nth(i);
    const wysokoscPunktu = dolna - Number(await p.getAttribute('cy'));
    expect(
      Math.abs(wysokoscPunktu - (Number(await p.getAttribute('data-gr')) / maks) * wysokosc),
    ).toBeLessThanOrEqual(1);
    await expect(p).toHaveAttribute('data-data', /^\d{4}-\d{2}-\d{2}$/);
  }
  // Usunięcie jednego notowania: o jeden punkt mniej, Cofnij przywraca.
  await notowania(page)
    .getByTestId('wiersz-historii')
    .first()
    .getByRole('button', { name: /^Usuń notowanie/ })
    .click();
  await expect(punkty).toHaveCount(OKNA.length - 1);
  await cofnij(page).click();
  await expect(punkty).toHaveCount(OKNA.length);
});

test('wyłącznik CENY_WLACZONE = false: brak sekcji i przycisków cen, plik v17 wczytuje się bez błędu', async ({
  page,
  baseURL,
}) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await otworz(page, baseURL, true);
  await expect(panel(page).getByTestId('suma-brutto')).toBeVisible();
  await otworzWiersz(page, 'okna-material');
  await page.waitForTimeout(2500); // sekcje doczytują się po pierwszej interakcji albo po 2 s
  await expect(sekcja(page)).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: /^Ceny w sklepach/ })).toHaveCount(0);
  expect(bledy).toEqual([]);
});

test('klawiatura i role: formularz sklepu wysyła Enter, pola mają etykiety, cele dotyku ≥ 44 px na telefonie', async ({
  page,
  baseURL,
  isMobile,
}) => {
  await otworz(page, baseURL);
  const s = sekcja(page);
  await expect(s.getByRole('form', { name: 'Nowy sklep' })).toBeVisible();
  await expect(s.getByRole('combobox', { name: 'Region sklepu' })).toBeVisible();
  await expect(s.getByRole('combobox', { name: 'Rodzaj sklepu' })).toBeVisible();
  await expect(s.getByLabel('Koszt dostawy (zł, puste — brak)')).toBeVisible();
  await expect(s.getByLabel('Szablon wyszukiwania (https, z jednym {q})')).toBeVisible();
  const nazwa = s.getByLabel('Nazwa sklepu');
  await nazwa.focus();
  await page.keyboard.type('Sklep z klawiatury');
  await page.keyboard.press('Enter');
  await expect(s.getByTestId('sklep')).toHaveCount(5);
  // Błędny szablon: komunikat przy formularzu, nic się nie dodaje.
  await nazwa.focus();
  await page.keyboard.type('Zły szablon');
  await s.getByLabel('Szablon wyszukiwania (https, z jednym {q})').focus();
  await page.keyboard.type('http://przyklad.example/?q={q}');
  await page.keyboard.press('Enter');
  await expect(s.getByRole('alert')).toContainText('https');
  await expect(s.getByTestId('sklep')).toHaveCount(5);
  if (!isMobile) return;
  for (const e of [
    s.getByRole('button', { name: 'Dodaj sklep' }),
    s.getByRole('button', { name: `Edytuj sklep ${SKLEP_A}` }),
    s.getByRole('button', { name: `Usuń sklep ${SKLEP_A}` }),
    s.getByLabel('Nazwa sklepu'),
    s.getByRole('combobox', { name: 'Region sklepu' }),
    notowania(page).getByRole('button', { name: 'Dodaj notowanie' }),
    notowania(page).getByLabel(/^Kwota notowania/),
  ]) {
    await e.scrollIntoViewIfNeeded();
    expect((await e.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  const przewija = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(przewija).toBe(false);
});

test('sklep z niepoprawnym szablonem (plik v17 go przepuszcza) pokazuje komunikat, a formularz go nie przyjmuje', async ({
  page,
  baseURL,
}) => {
  // Dane logowania w adresie: schemat pliku to przepuszcza, `linkSprawdz` odrzuca.
  const dane = JSON.parse(PROJEKT) as { costs: { shops: { searchUrl?: string }[] } };
  const pierwszy = dane.costs.shops[0];
  if (!pierwszy) throw new Error('Wzorzec bez sklepów');
  pierwszy.searchUrl = 'https://u:p@sklep.example/szukaj?q={q}';
  await otworz(page, baseURL, false, JSON.stringify(dane));
  const s = sekcja(page);
  await expect(s.getByTestId('sklep').first()).toContainText(
    'Link sklepu niepoprawny — popraw w edycji',
  );
  await expect(s.getByTestId('sklep').nth(1)).not.toContainText('Link sklepu niepoprawny');
  await s.getByRole('button', { name: `Edytuj sklep ${SKLEP_A}` }).click();
  await s.getByRole('button', { name: 'Zapisz sklep' }).click();
  await expect(s.getByRole('alert')).toContainText('Szablon wyszukiwania:');
  await s
    .getByLabel('Szablon wyszukiwania (https, z jednym {q})')
    .fill('https://sklep.example/?q={q}');
  await s.getByRole('button', { name: 'Zapisz sklep' }).click();
  await expect(s.getByTestId('sklep').first()).not.toContainText('Link sklepu niepoprawny');
});

type Rgb = readonly [number, number, number];
async function kolory(e: Locator): Promise<{ tekst: Rgb; tlo: Rgb }> {
  return e.evaluate((el) => {
    const kanwa = document.createElement('canvas');
    kanwa.width = kanwa.height = 1;
    const k = kanwa.getContext('2d', { willReadFrequently: true });
    if (!k) throw new Error('Brak kanwy');
    const piksel = (css: string) => {
      k.clearRect(0, 0, 1, 1);
      k.fillStyle = css;
      k.fillRect(0, 0, 1, 1);
      const d = k.getImageData(0, 0, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, d[3] ?? 0] as const;
    };
    let tlo: Rgb = [255, 255, 255];
    for (let n: Element | null = el; n; n = n.parentElement) {
      const p = piksel(getComputedStyle(n).backgroundColor);
      if (p[3] === 255) {
        tlo = [p[0], p[1], p[2]];
        break;
      }
    }
    const t = piksel(getComputedStyle(el).color);
    return { tekst: [t[0], t[1], t[2]] as const, tlo };
  });
}
const jasnosc = (c: Rgb) => {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const kontrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [jasnosc(a), jasnosc(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

for (const schemat of ['light', 'dark'] as const) {
  test.describe(`motyw ${schemat}`, () => {
    test.use({ colorScheme: schemat });
    test('kontrast AA: plakietka „może być nieaktualna”, opisy notowań i sklepów', async ({
      page,
      baseURL,
    }) => {
      await otworz(page, baseURL);
      await wybierzCel(page, 'price-item:okna-material');
      const elementy = [
        notowania(page).getByTestId('plakietka-nieaktualna').first(),
        notowania(page).getByTestId('notowanie-aktualne').first().locator('p').nth(2),
        sekcja(page).getByTestId('sklep').first(),
        sekcja(page).locator('> p').first(),
      ];
      for (const e of elementy) {
        const { tekst, tlo } = await kolory(e);
        expect(kontrast(tekst, tlo)).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
}
