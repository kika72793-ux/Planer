import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/*
 * E17-02c — panel „Kosztorys” na wzorcu `kosztorys-dom` z cennikiem FIKCYJNYM wstrzykniętym w teście
 * (`window.__PLANER_KOSZTORYS__`, tylko w trybie e2e): sumy w panelu = `kosztorys-dom.kosztorys.json`,
 * wpisanie ceny zmienia wartość wiersza i sumę o oczekiwaną kwotę (jedno „Cofnij” przywraca), dodanie okna
 * zwiększa ilość okien, wyłącznik, klawiatura, cele dotyku i kontrast.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const PROJEKT = wzor('kosztorys-dom.planer.json');
const CENNIK: unknown = JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json'));
const WARIANTY: unknown = JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json'));
/** Założenia przedmiaru wzorca (jak `przedmiar-licz.py` / `tests/jednostkowe/koszty/pomocnicze.ts`). */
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
const OCZEKIWANY = JSON.parse(wzor('kosztorys-dom.kosztorys.json')) as {
  pozycje: { klucz: string; etap: string; nettoGr: number; vatGr: number; bruttoGr: number }[];
  etapy: Record<string, { nettoGr: number; vatGr: number; bruttoGr: number }>;
  razem: { nettoGr: number; vatGr: number; bruttoGr: number };
};

async function otworz(page: Page, opcje: { wzorzec?: boolean; podmiana?: boolean } = {}) {
  const { wzorzec = true, podmiana = true } = opcje;
  if (podmiana) {
    await page.addInitScript(
      (d) => {
        (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
      },
      { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
    );
  }
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (wzorzec) {
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: 'kosztorys-dom.planer.json',
      mimeType: 'application/json',
      buffer: Buffer.from(PROJEKT),
    });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  }
}

const panel = (page: Page) => page.getByTestId('kosztorys');
const gr = async (l: Locator) => Number(await l.getAttribute('data-gr'));
const wiersz = (page: Page, klucz: string) =>
  panel(page).locator(`[data-testid="wiersz-kosztorysu"][data-klucz="${klucz}"]`);

async function otworzEtap(page: Page, etap: string) {
  const przycisk = panel(page).getByTestId(`etap-kosztorysu-${etap}`).getByRole('button').first();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
}

test('sumy w panelu = ręczny kosztorys wzorca (netto, VAT, brutto i etapy)', async ({ page }) => {
  await otworz(page);
  await expect(panel(page).getByTestId('zastrzezenie-kosztorysu')).toContainText(
    'nie zastępuje kosztorysu inwestorskiego ani oferty wykonawcy',
  );
  await expect(panel(page).getByTestId('suma-brutto')).toBeVisible();
  expect(await gr(panel(page).getByTestId('suma-brutto'))).toBe(OCZEKIWANY.razem.bruttoGr);
  expect(await gr(panel(page).getByTestId('suma-netto'))).toBe(OCZEKIWANY.razem.nettoGr);
  expect(await gr(panel(page).getByTestId('suma-vat'))).toBe(OCZEKIWANY.razem.vatGr);
  for (const [etap, s] of Object.entries(OCZEKIWANY.etapy)) {
    const naglowek = panel(page)
      .getByTestId(`etap-kosztorysu-${etap}`)
      .locator('button span[data-gr]');
    expect(await gr(naglowek), etap).toBe(s.bruttoGr);
  }
  // Wzorzec ma pozycję własną bez stawki VAT → kosztorys niepełny (liczony w netto).
  await expect(panel(page).getByTestId('kosztorys-niepelny')).toContainText('Kosztorys niepełny');
});

test('wpisanie ceny „123,45”: wartość wiersza i suma zmieniają się o oczekiwaną kwotę, Cofnij przywraca', async ({
  page,
}) => {
  await otworz(page);
  const klucz = 'dom-1/drzwi-zewnetrzne/dom-1-parter|drzwi-zewnetrzne-material';
  const przed = OCZEKIWANY.pozycje.find((p) => p.klucz === klucz);
  if (!przed) throw new Error('Brak pozycji wzorca');
  await otworzEtap(page, przed.etap);
  const w = wiersz(page, klucz);
  await expect(w).toBeVisible();
  await expect(w).toHaveAttribute('data-brutto-gr', String(przed.bruttoGr));

  // 123,45 zł netto, stawka 10 % (wpisana w projekcie), połowa w górę: VAT 1 234,5 → 1 235 gr.
  const netto = 12345;
  const vat = Math.round(netto * 0.1 + 1e-9);
  const brutto = netto + vat;
  const pole = w.getByLabel(/^Cena jednostkowa \(zł\):/);
  await pole.focus();
  await expect(pole).toHaveValue('1500,00');
  await pole.fill('123,45');
  await pole.press('Enter');

  await expect(w).toHaveAttribute('data-brutto-gr', String(brutto));
  await expect(w.getByTestId('plakietka-ceny')).toHaveText('Twoja');
  expect(await gr(panel(page).getByTestId('suma-brutto'))).toBe(
    OCZEKIWANY.razem.bruttoGr - przed.bruttoGr + brutto,
  );

  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(w).toHaveAttribute('data-brutto-gr', String(przed.bruttoGr));
  expect(await gr(panel(page).getByTestId('suma-brutto'))).toBe(OCZEKIWANY.razem.bruttoGr);
});

test('dodanie okna w 2D zwiększa ilość okien w kosztorysie o 1', async ({ page }) => {
  await otworz(page);
  const klucz = 'dom-1/okna/dom-1-parter|okna-material';
  await otworzEtap(page, 'stan-surowy-zamkniety');
  const ilosc = wiersz(page, klucz).getByTestId('ilosc-pozycji');
  await expect(ilosc).toHaveText('4 szt.');

  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  const dodaj = page.getByTestId('panel-obiektu').getByRole('button', { name: /^Dodaj okno — / });
  await expect(dodaj.first()).toBeVisible();
  const n = await dodaj.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    await dodaj.nth(i).click();
    if ((await ilosc.textContent()) === '5 szt.') break;
  }
  await expect(ilosc).toHaveText('5 szt.');
});

test('„Utwórz kosztorys” bez cen: pusty stan zamiast „0,00 zł”, „Wpisz ceny” i „Wczytaj plik cen” działają', async ({
  page,
}) => {
  // Cennik z danych: struktura bez cen — wszystkie pozycje „brak ceny”.
  await otworz(page, { wzorzec: false, podmiana: false });
  await panel(page).getByRole('button', { name: 'Utwórz kosztorys' }).click();
  const pusty = panel(page).getByTestId('kosztorys-bez-cen');
  await expect(pusty).toBeVisible();
  await expect(pusty).toContainText('Nie mamy jeszcze cen');
  await expect(panel(page).getByTestId('sumy-kosztorysu')).toHaveCount(0);
  await expect(panel(page).getByTestId('suma-brutto')).toHaveCount(0);
  await expect(panel(page)).not.toContainText('0,00 zł');

  // „Wczytaj plik cen” przenosi fokus do sekcji pliku (doczytywana leniwie).
  await expect(panel(page).getByTestId('plik-cen')).toBeVisible();
  await pusty.getByRole('button', { name: 'Wczytaj plik cen' }).click();
  await expect(panel(page).getByTestId('plik-cen').getByRole('button').first()).toBeFocused();

  await pusty.getByRole('button', { name: 'Wpisz ceny' }).click();
  const pole = panel(page).locator('[data-brak-ceny="true"] input').first();
  await expect(pole).toBeFocused();
  await pole.fill('10');
  await pole.press('Enter');
  await expect(
    panel(page).locator('[data-testid="wiersz-kosztorysu"]').first().getByTestId('plakietka-ceny'),
  ).toHaveText('Twoja');

  // Część cen: sumy wracają, z jawną informacją, ile pozycji ma cenę; licznik i przejście dalej.
  await expect(panel(page).getByTestId('kosztorys-bez-cen')).toHaveCount(0);
  await expect(panel(page).getByTestId('sumy-kosztorysu')).toContainText(
    /Razem brutto \(z ceną: \d+ z \d+\)/,
  );
  const licznik = panel(page).getByTestId('bez-ceny');
  await expect(licznik).toContainText('pozycji bez ceny');
  await expect(licznik.getByRole('button', { name: 'Przejdź do pierwszej' })).toBeVisible();
});

test('stawka VAT „wpisana przez Ciebie”: wpisanie i usunięcie to osobne operacje', async ({
  page,
}) => {
  await otworz(page, { wzorzec: false, podmiana: false });
  await panel(page).getByRole('button', { name: 'Utwórz kosztorys' }).click();
  const stawka = panel(page).getByTestId('stawka-vat-podstawowa');
  const pole = stawka.getByLabel('Stawka VAT (%): podstawowa', { exact: true });
  await pole.fill('8');
  await pole.press('Enter');
  await expect(stawka.getByTestId('zrodlo-stawki')).toHaveText('wpisana przez Ciebie');
  await stawka.getByRole('button', { name: /^Usuń moją stawkę/ }).click();
  await expect(stawka.getByTestId('zrodlo-stawki')).not.toHaveText('wpisana przez Ciebie');
});

test('wyłącznik KOSZTORYS_WLACZONY = false: plik v16 wczytuje się bez panelu i bez błędu', async ({
  page,
}) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page.addInitScript(() => {
    (
      window as unknown as { __PLANER_KOSZTORYS_WLACZONY__: boolean }
    ).__PLANER_KOSZTORYS_WLACZONY__ = false;
  });
  await otworz(page, { podmiana: false });
  await page.waitForTimeout(2500); // panele doczytują się po pierwszej interakcji albo po 2 s
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByTestId('lista-kontrolna')).toBeVisible();
  expect(bledy).toEqual([]);
});

test('panel osiągalny klawiaturą: etap to przycisk z aria-expanded, pola mają etykiety', async ({
  page,
}) => {
  await otworz(page);
  const etap = panel(page).getByTestId('etap-kosztorysu-stan-zero').getByRole('button').first();
  await etap.focus();
  await expect(etap).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(etap).toHaveAttribute('aria-expanded', 'true');
  await expect(panel(page).getByRole('combobox', { name: 'Region cen' })).toBeVisible();
  await expect(panel(page).getByLabel('Stawka VAT (%): podstawowa', { exact: true })).toBeVisible();
  await expect(panel(page).getByLabel('Szerokość ławy fundamentowej')).toBeVisible();
  await expect(panel(page).getByRole('form', { name: 'Nowa pozycja własna' })).toBeVisible();
});

test('telefon: cele dotyku panelu kosztorysu ≥ 44 px', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await otworz(page);
  await otworzEtap(page, 'stan-surowy-zamkniety');
  const elementy: Locator[] = [
    panel(page).getByRole('combobox', { name: 'Region cen' }),
    panel(page).getByTestId('etap-kosztorysu-stan-zero').getByRole('button').first(),
    panel(page)
      .getByLabel(/^Cena jednostkowa \(zł\):/)
      .first(),
    panel(page).getByRole('button', { name: 'Dodaj pozycję własną' }),
    panel(page).getByLabel('Nazwa pozycji własnej'),
  ];
  for (const e of elementy) {
    await e.scrollIntoViewIfNeeded();
    expect((await e.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});

test('cena 0 zł pozycji bez ceny i stawka 0 % zapisują się (puste pole, wartość 0)', async ({
  page,
}) => {
  await otworz(page, { wzorzec: false, podmiana: false });
  await panel(page).getByRole('button', { name: 'Utwórz kosztorys' }).click();
  await panel(page).getByRole('button', { name: 'Wpisz ceny' }).click();
  const pole = panel(page).locator('[data-brak-ceny="true"] input').first();
  await expect(pole).toBeFocused();
  const klucz = await pole
    .locator('xpath=ancestor::li[@data-testid="wiersz-kosztorysu"]')
    .getAttribute('data-klucz');
  const w = wiersz(page, klucz ?? '');
  await pole.fill('0');
  await pole.press('Enter');
  await expect(w.getByTestId('plakietka-ceny')).toHaveText('Twoja');
  await expect(w.getByTestId('cena-jednostkowa')).toHaveAttribute('data-gr', '0');
  await expect(w).toHaveAttribute('data-brutto-gr', '0');

  const stawka = panel(page).getByTestId('stawka-vat-podstawowa');
  const poleStawki = stawka.getByLabel('Stawka VAT (%): podstawowa', { exact: true });
  await expect(poleStawki).toHaveValue('');
  await expect(stawka.getByTestId('zrodlo-stawki')).toHaveText(
    'stawka VAT: wpisz z oferty lub faktury',
  );
  await poleStawki.fill('0');
  await poleStawki.press('Enter');
  await expect(stawka.getByTestId('zrodlo-stawki')).toHaveText('wpisana przez Ciebie');
  await expect(poleStawki).toHaveValue('0,00 %');
});

test('plan 0 zł etapu bez planu ręcznego zapisuje się', async ({ page }) => {
  await otworz(page);
  const wiersze = panel(page).getByTestId('wiersz-budzetu');
  await expect(wiersze.first()).toBeVisible();
  const bezPlanu = wiersze.filter({
    hasNot: page.getByRole('button', { name: /^z kosztorysu: plan etapu/ }),
  });
  const w = bezPlanu.first();
  const etap = await w.getAttribute('data-etap');
  const pole = w.getByLabel(/^Plan ręczny etapu \(zł\):/);
  await expect(pole).toHaveValue('');
  await pole.fill('0');
  await pole.press('Enter');
  const poZapisie = panel(page).locator(`[data-testid="wiersz-budzetu"][data-etap="${etap}"]`);
  await expect(poZapisie.getByRole('button', { name: /^z kosztorysu: plan etapu/ })).toBeVisible();
  await expect(poZapisie.locator('td[data-gr]').first()).toHaveAttribute('data-gr', '0');
});

test('netto/brutto przy istniejącej cenie: jedna operacja od razu, Cofnij odświeża przełącznik', async ({
  page,
}) => {
  await otworz(page);
  const klucz = 'dom-1/drzwi-zewnetrzne/dom-1-parter|drzwi-zewnetrzne-material';
  const przed = OCZEKIWANY.pozycje.find((p) => p.klucz === klucz);
  if (!przed) throw new Error('Brak pozycji wzorca');
  await otworzEtap(page, przed.etap);
  const w = wiersz(page, klucz);
  const rodzaj = w.getByLabel(/^Rodzaj ceny:/);
  const cena = w.getByTestId('cena-jednostkowa');
  const kwota = await cena.getAttribute('data-gr');
  const byl = await rodzaj.inputValue();
  const nowy = byl === 'netto' ? 'brutto' : 'netto';
  const opis = (r: string) => (r === 'brutto' ? / z VAT / : / netto /);
  await expect(cena).toHaveText(opis(byl));

  await rodzaj.selectOption(nowy);
  await expect(cena).toHaveText(opis(nowy));
  await expect(cena).toHaveAttribute('data-gr', kwota ?? '');
  await expect(w.getByTestId('plakietka-ceny')).toHaveText('Twoja');
  await expect(w).not.toHaveAttribute('data-brutto-gr', String(przed.bruttoGr));

  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(rodzaj).toHaveValue(byl);
  await expect(cena).toHaveText(opis(byl));
  await expect(w).toHaveAttribute('data-brutto-gr', String(przed.bruttoGr));
});

test('pozycja z kwotą poza zakresem: komunikat w „Kosztorys niepełny”', async ({ page }) => {
  await otworz(page);
  const form = panel(page).getByRole('form', { name: 'Nowa pozycja własna' });
  await form.getByLabel('Nazwa pozycji własnej').fill('Pozycja olbrzymia');
  await form.getByLabel('Jednostka pozycji własnej').selectOption('szt');
  await form.getByLabel('Ilość pozycji własnej').fill('1000000000');
  await form.getByLabel('Cena jednostkowa pozycji własnej (zł)').fill('1000000000');
  await form.getByRole('button', { name: 'Dodaj pozycję własną' }).click();
  const komunikat = panel(page).getByTestId('kosztorys-niepelny').getByTestId('poza-zakresem');
  await expect(komunikat).toContainText('poza zakresem obliczeń');
  await expect(komunikat).toContainText('Pozycja olbrzymia');
});

test('telefon: wejście w pole ceny zaznacza cały tekst', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'zaznaczenie po dotknięciu sprawdzamy na telefonie');
  await otworz(page);
  await otworzEtap(page, 'stan-surowy-zamkniety');
  const pole = panel(page)
    .getByLabel(/^Cena jednostkowa \(zł\):/)
    .first();
  await pole.scrollIntoViewIfNeeded();
  await pole.tap();
  await expect(pole).toBeFocused();
  await expect(pole).not.toHaveValue('');
  const tekst = await pole.inputValue();
  await expect
    .poll(() =>
      pole.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd, el.value]),
    )
    .toEqual([0, tekst.length, tekst]);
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
    test('kontrast AA: plakietki cen, niepełny kosztorys i zastrzeżenie', async ({ page }) => {
      await otworz(page, { wzorzec: false, podmiana: false });
      await panel(page).getByRole('button', { name: 'Utwórz kosztorys' }).click();
      const pusty = panel(page).getByTestId('kosztorys-bez-cen');
      await expect(pusty).toBeVisible();
      for (const e of [pusty, pusty.getByRole('button', { name: 'Wpisz ceny' })]) {
        const { tekst, tlo } = await kolory(e);
        expect(kontrast(tekst, tlo)).toBeGreaterThanOrEqual(4.5);
      }
      // Po wpisaniu jednej ceny — kosztorys niepełny (sumy częściowe).
      await pusty.getByRole('button', { name: 'Wpisz ceny' }).click();
      const pole = panel(page).locator('[data-brak-ceny="true"] input').first();
      await pole.fill('10');
      await pole.press('Enter');
      await otworzEtap(page, 'stan-zero');
      const elementy = [
        panel(page).getByTestId('zastrzezenie-kosztorysu'),
        panel(page).getByTestId('kosztorys-niepelny'),
        panel(page).getByTestId('plakietka-ceny').last(),
        panel(page).getByTestId('bez-ceny').locator('span').first(),
      ];
      for (const e of elementy) {
        const { tekst, tlo } = await kolory(e);
        expect(kontrast(tekst, tlo)).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
}
