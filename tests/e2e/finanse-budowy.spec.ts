import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { dataPl } from './dataPl';
import { klikNaglowka } from './naglowek';

/*
 * E22-03b — zakładka „Finanse” panelu „Kosztorys” na wzorcu `finanse-dom` (cennik fikcyjny wstrzyknięty w teście):
 * harmonogram rzeczowo-finansowy i braki = `finanse-dom.oczekiwane.json` (skrypt `finanse-dom-licz.py`), dołączenie
 * faktury, transza na pustym projekcie (jedno „Cofnij” cofa kosztorys i transzę), zmiana przyjęta i suma budżetu,
 * CSV = `finanse-dom.oczekiwane.csv` (sekcje z dwóch dni, bo oczekiwany plik łączy dwa dni oceny), wyłączone funkcje,
 * klawiatura i cele dotyku. Czas aplikacji jest ustalony (`page.clock`).
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const PROJEKT = wzor('finanse-dom.projekt.json');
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
interface Oczekiwane {
  dzien: string;
  hrf: {
    id: string;
    planKosztuGr: number | null;
    wydatkiDoDniaGr: number;
    roznicaGr: number;
    dataPlanu: string | null;
  }[];
  kompletnosc: Record<
    string,
    {
      brakuje: { faktury: number; zdjecia: number; wpisy: number; punkty: string[] };
      komplet: boolean;
    }
  >;
  rata: { dzien: string; liczbaRat: number; sumaGr: number }[];
  wplyw: { przyjeteGr: number; proponowaneGr: number; odrzuconeGr: number };
}
const OCZEKIWANE = JSON.parse(wzor('finanse-dom.oczekiwane.json')) as Oczekiwane;
const CSV = wzor('finanse-dom.oczekiwane.csv');
const DZIEN_RATY = OCZEKIWANE.rata[2]?.dzien ?? '';

interface Opcje {
  wzorzec?: boolean;
  dzien?: string;
  wyl?: string[];
  kosztorysWylaczony?: boolean;
  wskazniki?: [unknown, unknown];
}

async function otworz(page: Page, o: Opcje = {}) {
  const { wzorzec = true, dzien = OCZEKIWANE.dzien } = o;
  await page.clock.setFixedTime(new Date(`${dzien}T10:00:00`));
  await page.addInitScript(
    ([d, wyl, wylKosztorys, wskazniki]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_KOSZTORYS__ = d;
      if (wylKosztorys) w.__PLANER_KOSZTORYS_WLACZONY__ = false;
      if (wskazniki) w.__PLANER_WSKAZNIKI__ = wskazniki;
      if (wyl)
        localStorage.setItem(
          'planer-dzialki:funkcje',
          JSON.stringify({ v: 1, f: 2, z: 'wlasny', wyl }),
        );
    },
    [
      { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
      o.wyl ?? null,
      o.kosztorysWylaczony ?? false,
      o.wskazniki ?? null,
    ] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (wzorzec) {
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: 'finanse-dom.planer.json',
      mimeType: 'application/json',
      buffer: Buffer.from(PROJEKT),
    });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  }
}

const panel = (page: Page) => page.getByTestId('kosztorys');
const finanse = (page: Page) => page.getByTestId('finanse-budowy');
const transza = (page: Page, id: string) =>
  finanse(page).locator(`[data-testid="transza"][data-id="${id}"]`);
const gr = async (l: Locator) => Number(await l.getAttribute('data-gr'));

async function wejdzWFinanse(page: Page) {
  await panel(page).getByRole('tab', { name: 'Finanse' }).click();
  await expect(finanse(page)).toBeVisible();
}

async function pobierzCsv(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await finanse(page).getByRole('button', { name: 'Pobierz CSV' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz plik' }).click();
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}

test('harmonogram rzeczowo-finansowy i braki = finanse-dom.oczekiwane.json', async ({ page }) => {
  await otworz(page);
  await expect(panel(page).getByRole('tab', { name: 'Kosztorys' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await wejdzWFinanse(page);
  await expect(finanse(page).getByTestId('transza')).toHaveCount(OCZEKIWANE.hrf.length);
  for (const w of OCZEKIWANE.hrf) {
    const t = transza(page, w.id);
    await expect(t.getByTestId('wydatki-transzy')).toHaveAttribute(
      'data-gr',
      String(w.wydatkiDoDniaGr),
    );
    await expect(t.getByTestId('roznica-transzy')).toHaveAttribute('data-gr', String(w.roznicaGr));
    await expect(t.getByTestId('plan-kosztu')).toHaveAttribute(
      'data-gr',
      String(w.planKosztuGr ?? ''),
    );
    await expect(t.getByTestId('data-planu')).toContainText(
      w.dataPlanu ? dataPl(w.dataPlanu) : 'brak',
    );
    const k = OCZEKIWANE.kompletnosc[w.id];
    const braki = t.getByTestId('braki-transzy');
    await expect(braki).toHaveAttribute('data-faktury', String(k?.brakuje.faktury));
    await expect(braki).toHaveAttribute('data-zdjecia', String(k?.brakuje.zdjecia));
    await expect(braki).toHaveAttribute('data-wpisy', String(k?.brakuje.wpisy));
    await expect(braki).toHaveAttribute('data-punkty', (k?.brakuje.punkty ?? []).join(' '));
    await expect(braki).toHaveAttribute('data-komplet', String(k?.komplet));
  }
  await expect(transza(page, 'tr-1')).toContainText('Do wniosku o transzę brakuje: 1 faktura');
  await expect(transza(page, 'tr-1')).toContainText('Dowody usunięte z projektu: 1');
  await expect(finanse(page).getByTestId('wplyw-przyjete')).toHaveAttribute(
    'data-gr',
    String(OCZEKIWANE.wplyw.przyjeteGr),
  );
  await expect(finanse(page).getByTestId('wplyw-proponowane')).toHaveAttribute(
    'data-gr',
    String(OCZEKIWANE.wplyw.proponowaneGr),
  );
  await expect(finanse(page).getByTestId('wplyw-odrzucone')).toHaveAttribute(
    'data-gr',
    String(OCZEKIWANE.wplyw.odrzuconeGr),
  );
});

test('rata informacyjna: kwota × pełne miesiące, z dopiskiem „bez oprocentowania”', async ({
  page,
}) => {
  await otworz(page, { dzien: DZIEN_RATY });
  await wejdzWFinanse(page);
  const rata = finanse(page).getByTestId('rata-informacyjna');
  await expect(rata).toContainText('bez oprocentowania — kwotę raty podaje bank');
  await expect(rata).toContainText('Informacyjnie');
  const oczek = OCZEKIWANE.rata[2];
  await expect(finanse(page).getByTestId('rata-suma')).toHaveAttribute(
    'data-gr',
    String(oczek?.sumaGr),
  );
  await expect(finanse(page).getByTestId('rata-suma')).toHaveAttribute(
    'data-rat',
    String(oczek?.liczbaRat),
  );
});

test('dołączenie faktury zmniejsza „brakuje” o 1, jedno „Cofnij” przywraca', async ({ page }) => {
  await otworz(page);
  await wejdzWFinanse(page);
  const t = transza(page, 'tr-4');
  const braki = t.getByTestId('braki-transzy');
  await expect(braki).toHaveAttribute('data-faktury', '1');
  await t.getByRole('button', { name: 'Dowody i wymagania' }).click();
  await t.getByRole('checkbox', { name: /Faktura 7\/2027/ }).check();
  await expect(braki).toHaveAttribute('data-faktury', '0');
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(braki).toHaveAttribute('data-faktury', '1');
  await expect(t.getByRole('checkbox', { name: /Faktura 7\/2027/ })).not.toBeChecked();
});

test('transza na pustym projekcie tworzy kosztorys; jedno „Cofnij” cofa oba', async ({ page }) => {
  await otworz(page, { wzorzec: false });
  await expect(panel(page).getByRole('button', { name: 'Utwórz kosztorys' })).toBeVisible();
  await wejdzWFinanse(page);
  await finanse(page).getByRole('button', { name: 'Dodaj transzę' }).click();
  const f = finanse(page).getByTestId('formularz-transzy');
  await f.getByLabel('Nazwa transzy').fill('Pierwsza');
  await f.getByLabel('Kwota transzy (zł)').fill('12 345,67');
  await f.getByRole('button', { name: 'Dodaj transzę do projektu' }).click();
  await expect(finanse(page).getByTestId('blad-finansow')).toContainText(
    'Wybierz co najmniej jeden etap',
  );
  await f.getByRole('checkbox').first().check();
  await f.getByRole('button', { name: 'Dodaj transzę do projektu' }).click();
  await expect(finanse(page).getByTestId('transza')).toHaveCount(1);
  await expect(finanse(page).getByTestId('kwota-transzy')).toHaveAttribute('data-gr', '1234567');
  await panel(page).getByRole('tab', { name: 'Kosztorys' }).click();
  await expect(panel(page).getByRole('button', { name: 'Utwórz kosztorys' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(panel(page).getByRole('button', { name: 'Utwórz kosztorys' })).toBeVisible();
  await wejdzWFinanse(page);
  await expect(finanse(page).getByTestId('transza')).toHaveCount(0);
});

test('zmiana przyjęta zmienia sumę wpływu; suma budżetu w „Kosztorys” bez zmian', async ({
  page,
}) => {
  await otworz(page);
  const suma = panel(page).getByTestId('suma-brutto');
  await expect(suma).toBeVisible();
  const przed = await gr(suma);
  await wejdzWFinanse(page);
  const z = finanse(page).locator('[data-testid="zmiana"][data-id="z-04"]');
  await z.getByRole('button', { name: 'Edytuj' }).click();
  const f = finanse(page).getByTestId('formularz-zmiany');
  await f.getByLabel('Status').selectOption('accepted');
  await f.getByRole('button', { name: 'Zapisz zmianę' }).click();
  await expect(z).toHaveAttribute('data-status', 'accepted');
  const przyjete = OCZEKIWANE.wplyw.przyjeteGr + 900000;
  await expect(finanse(page).getByTestId('wplyw-przyjete')).toHaveAttribute(
    'data-gr',
    String(przyjete),
  );
  // Nowa zmiana ujemna (rejestr: aneks, wykonawca, różnica ze znakiem).
  await finanse(page).getByRole('button', { name: 'Dodaj zmianę' }).click();
  await f.getByLabel('Tytuł zmiany').fill('Rezygnacja z garażu');
  await f.getByLabel('Różnica brutto (zł, ze znakiem)').fill('-1 000,50');
  await f.getByLabel('Status').selectOption('accepted');
  await f.getByRole('button', { name: 'Dodaj zmianę do rejestru' }).click();
  await expect(finanse(page).getByTestId('wplyw-przyjete')).toHaveAttribute(
    'data-gr',
    String(przyjete - 100050),
  );
  await panel(page).getByRole('tab', { name: 'Kosztorys' }).click();
  await expect(suma).toHaveAttribute('data-gr', String(przed));
});

test('CSV finansów = finanse-dom.oczekiwane.csv (sekcje z dwóch dni oceny)', async ({
  page,
  context,
}) => {
  const sekcje = (t: string) => t.split(/\r?\n\r?\n/);
  const oczekiwane = sekcje(CSV);
  await otworz(page);
  await wejdzWFinanse(page);
  const dzien1 = sekcje(await pobierzCsv(page));
  expect(dzien1[0]).toBe(oczekiwane[0]);
  const strona2 = await context.newPage();
  await otworz(strona2, { dzien: DZIEN_RATY });
  await wejdzWFinanse(strona2);
  const dzien2 = sekcje(await pobierzCsv(strona2));
  expect(dzien2.slice(1)).toEqual(oczekiwane.slice(1));
});

test('wyłączone „zmiany”: brak rejestru, transze zostają', async ({ page }) => {
  await otworz(page, { wyl: ['zmiany'] });
  await wejdzWFinanse(page);
  await expect(finanse(page).getByTestId('transza')).toHaveCount(4);
  await expect(page.getByTestId('rejestr-zmian')).toHaveCount(0);
});

test('wyłączone „finanse-budowy”: tylko rejestr zmian, bez transz i raty', async ({ page }) => {
  await otworz(page, { wyl: ['finanse-budowy'] });
  await wejdzWFinanse(page);
  await expect(finanse(page).getByTestId('rejestr-zmian')).toBeVisible();
  await expect(finanse(page).getByTestId('transze')).toHaveCount(0);
  await expect(finanse(page).getByTestId('rata')).toHaveCount(0);
});

test('wyłączony „kosztorys”: brak panelu i zakładki, dane finansowe zostają w pliku', async ({
  page,
}) => {
  await otworz(page, { kosztorysWylaczony: true });
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Finanse' })).toHaveCount(0);
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('dane finansowe budowy');
  await okno.getByRole('button', { name: 'Zapisz plik' }).click();
  const zapis = JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as {
    costs: unknown;
  };
  expect(zapis.costs).toEqual((JSON.parse(PROJEKT) as { costs: unknown }).costs);
});

test('wskaźniki: linia porównania tylko z danymi', async ({ page }) => {
  await otworz(page);
  await wejdzWFinanse(page);
  await expect(finanse(page).getByTestId('rata')).toBeVisible();
  await expect(finanse(page).getByTestId('porownanie-wskaznikow')).toHaveCount(0);
  const strona2 = await page.context().newPage();
  const stany = JSON.parse(
    readFileSync(new URL('../../dane/ceny/stany-budowy.json', import.meta.url), 'utf8'),
  ) as unknown;
  const wskazniki = {
    wersja: '0.0.1',
    wskazniki: [
      {
        id: 'test-sso',
        stan: 'sso',
        grNaM2: 500000,
        podstawa: 'zabudowy',
        data: '2028-06-01',
        zrodlo: {
          opis: 'Dane wymyślone na potrzeby testów',
          url: 'https://example.org/test',
          dostep: '2028-06-02',
        },
      },
    ],
    doUzupelnienia: [],
  };
  await otworz(strona2, { wskazniki: [wskazniki, stany] });
  await wejdzWFinanse(strona2);
  const linia = finanse(strona2).getByTestId('porownanie');
  await expect(linia).toHaveCount(1);
  await expect(linia).toContainText('orientacyjnie');
});

test('klawiatura i cele dotyku: zakładki ze strzałkami, przyciski ≥ 44 px na telefonie', async ({
  page,
  isMobile,
}) => {
  await otworz(page);
  const kosztorys = panel(page).getByRole('tab', { name: 'Kosztorys' });
  await kosztorys.focus();
  await page.keyboard.press('ArrowRight');
  await expect(panel(page).getByRole('tab', { name: 'Finanse' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(panel(page).getByRole('tab', { name: 'Finanse' })).toBeFocused();
  await expect(finanse(page)).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(kosztorys).toHaveAttribute('aria-selected', 'true');
  await wejdzWFinanse(page);
  if (isMobile) {
    for (const nazwa of ['Dodaj transzę', 'Dodaj zmianę']) {
      const przycisk = finanse(page).getByRole('button', { name: nazwa }).first();
      await przycisk.scrollIntoViewIfNeeded();
      expect((await przycisk.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    const szerokosc = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(szerokosc).toBeLessThanOrEqual(0);
  }
});
