import { readFileSync, statSync } from 'node:fs';
import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { tekstDlugiejHistorii } from '../wzorcowe/generujDlugaHistorie';
import { klikNaglowka, przyciskNaglowka } from './naglowek';

/*
 * E20-04c — „Udostępnij” obok „Pobierz” w sześciu eksportach (profile `telefon` i `tablet`):
 * plik projektu, PDF rzutu, kosztorys (CSV i PDF), lista zakupów (CSV i PDF), zdjęcie sceny 3D,
 * zdjęcie z notatnika. `navigator.share` / `canShare` podstawione w `addInitScript` (Chromium na
 * Linuksie ich nie ma): podstawka zapisuje nazwę, typ, rozmiar i stan aktywacji użytkownika.
 */

interface Udostepniony {
  nazwa: string;
  typ: string;
  rozmiar: number;
  aktywna: boolean;
}

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** Podstawka Web Share: `tryb` = 'ok' | 'abort'; wywołania w `window.__udostepnione`. */
async function podstawUdostepnianie(page: Page, tryb: 'ok' | 'abort' = 'ok') {
  await page.addInitScript((t) => {
    const w = window as unknown as { __udostepnione: unknown[] };
    w.__udostepnione = [];
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (dane: { files?: File[] }) => {
        const aktywna = navigator.userActivation?.isActive ?? false;
        if (t === 'abort') throw new DOMException('Anulowano', 'AbortError');
        for (const f of dane.files ?? []) {
          w.__udostepnione.push({ nazwa: f.name, typ: f.type, rozmiar: f.size, aktywna });
        }
      },
    });
  }, tryb);
}

const udostepnione = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __udostepnione: Udostepniony[] }).__udostepnione ?? [],
  );

async function ostatnie(page: Page): Promise<Udostepniony> {
  await expect.poll(async () => (await udostepnione(page)).length).toBeGreaterThan(0);
  const lista = await udostepnione(page);
  return lista[lista.length - 1] as Udostepniony;
}

const MIME: Record<string, string> = {
  json: 'application/json',
  pdf: 'application/pdf',
  csv: 'text/csv;charset=utf-8',
  png: 'image/png',
};

/** Przekazany plik ma nazwę, typ MIME i rozmiar pliku z „Pobierz”. */
async function porownaj(page: Page, pobrany: Download) {
  const nazwa = pobrany.suggestedFilename();
  const rozmiar = statSync((await pobrany.path()) ?? '').size;
  const wyslany = await ostatnie(page);
  expect(wyslany.nazwa).toBe(nazwa);
  expect(wyslany.rozmiar).toBe(rozmiar);
  const typ = MIME[nazwa.split('.').pop() ?? ''];
  expect(wyslany.typ).toBe(typ);
}

async function pobierzI(page: Page, przycisk: Locator): Promise<Download> {
  const pobranie = page.waitForEvent('download');
  await przycisk.click();
  return pobranie;
}

/* ---------- przygotowanie każdego eksportu ---------- */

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

async function otworzDemo(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

async function otworzKosztorys(page: Page) {
  await page.clock.setFixedTime(new Date('2027-09-01T12:00:00'));
  await page.addInitScript(
    (d) => {
      (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
    },
    {
      cennik: JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json')),
      zalozenia: ZALOZENIA,
      warianty: JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json')),
    },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'kosztorys-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(wzor('kosztorys-dom.planer.json')),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  const eksport = page.getByTestId('kosztorys').getByTestId('eksport-kosztorysu');
  await expect(eksport).toBeVisible();
  await expect(eksport.getByTestId('eksport-czeka')).toHaveCount(0);
  return eksport;
}

async function otworzListeZakupow(page: Page) {
  const projekt = JSON.parse(wzor('ceny-dom.planer.json')) as unknown;
  await page.clock.setFixedTime(new Date('2026-06-01T12:00:00'));
  await page.addInitScript(
    (d) => {
      (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
    },
    {
      cennik: JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json')),
      zalozenia: ZALOZENIA,
      warianty: JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json')),
      materialy: JSON.parse(wzor('ceny-dom.materialy-fikcyjne.json')),
    },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'ceny-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(projekt)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  const lista = page.getByTestId('lista-zakupow');
  await expect(lista.getByRole('heading', { name: 'Lista zakupów' })).toBeVisible();
  return lista;
}

async function otworzNotatnik(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('plan-budowy').getByRole('button', { name: 'Utwórz plan budowy' }).click();
  const notatnik = page.getByTestId('notatnik-budowy');
  const formularz = notatnik.getByTestId('formularz-wpisu');
  await expect(formularz).toBeVisible();
  await formularz
    .getByTestId('zdjecie-plik')
    .setInputFiles({ name: 'lawa.png', mimeType: 'image/png', buffer: PNG });
  await expect(formularz.getByTestId('miniatura')).toBeVisible();
  await formularz.getByLabel('Treść wpisu').fill('Ława ze zdjęciem');
  await formularz.getByRole('button', { name: 'Dodaj wpis' }).click();
  const wpis = notatnik.getByTestId('wpis').first();
  await wpis.getByRole('button', { name: 'Powiększ zdjęcie' }).click();
  const podglad = page.getByRole('dialog', { name: 'Podgląd zdjęcia' });
  await expect(podglad).toBeVisible();
  return podglad;
}

async function otworzScene3D(page: Page) {
  await page.goto('/');
  const trzyD = page.getByRole('button', { name: '3D', exact: true });
  await expect(trzyD).toBeVisible();
  if ((await trzyD.getAttribute('aria-pressed')) !== 'true') await trzyD.click();
  await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });
}

async function zrobZdjecieSceny(page: Page): Promise<Download> {
  await page.getByRole('button', { name: 'Zdjęcie', exact: true }).tap();
  const pobranie = page.waitForEvent('download');
  await page
    .getByRole('menu', { name: 'Zdjęcie widoku 3D' })
    .getByRole('menuitem', { name: 'Ekran' })
    .tap();
  return pobranie;
}

/* ---------- testy: przekazany plik = plik z „Pobierz” ---------- */

// Spec dotykowy (plan: telefon, tablet) — na desktopie bez dotyku `.tap()` nie działa.
test.beforeEach(({ isMobile }) => {
  test.skip(!isMobile, 'spec dotykowy (telefon, tablet)');
});

test.describe('Udostępnij = plik z „Pobierz” (nazwa, typ, rozmiar)', () => {
  test.beforeEach(async ({ page }) => podstawUdostepnianie(page));

  test('plik projektu', async ({ page }) => {
    await otworzDemo(page);
    const pobrany = await pobierzI(page, await przyciskNaglowka(page, 'Zapisz plik'));
    const okno = page.getByTestId('po-zapisie');
    await expect(okno).toBeVisible();
    await okno.getByRole('button', { name: 'Udostępnij plik projektu' }).click();
    await porownaj(page, pobrany);
    await expect(okno.getByRole('status')).toContainText('Udostępniono');
    await okno.getByRole('button', { name: 'Zamknij' }).click();
    await expect(okno).toHaveCount(0);
  });

  test('plik projektu z długą historią: udostępniany domyślnie bez historii, z wyborem z historią', async ({
    page,
  }) => {
    await otworzDemo(page);
    await page
      .getByTestId('wybor-pliku')

      .setInputFiles({
        name: 'dluga-historia.planer.json',
        mimeType: 'application/json',
        buffer: Buffer.from(tekstDlugiejHistorii()),
      });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
    const pobrany = await pobierzI(page, await przyciskNaglowka(page, 'Zapisz plik'));
    const rozmiarPelny = statSync((await pobrany.path()) ?? '').size;
    const okno = page.getByTestId('po-zapisie');
    await expect(okno).toBeVisible();
    const historia = okno.getByLabel(/Dołącz historię zmian/);
    await expect(historia).not.toBeChecked();
    await okno.getByRole('button', { name: 'Udostępnij plik projektu' }).click();
    const bez = await ostatnie(page);
    expect(bez.nazwa).toBe(pobrany.suggestedFilename());
    expect(bez.rozmiar).toBeLessThan(20_000);
    expect(bez.rozmiar).toBeLessThan(rozmiarPelny);
    await historia.check();
    await okno.getByRole('button', { name: 'Udostępnij plik projektu' }).click();
    await expect.poll(async () => (await udostepnione(page)).length).toBe(2);
    expect((await ostatnie(page)).rozmiar).toBe(rozmiarPelny);
  });

  test('PDF rzutu: share w obsłudze kliknięcia', async ({ page }) => {
    await otworzDemo(page);
    await klikNaglowka(page, 'Eksport PDF');
    const panel = page.getByTestId('panel-eksportu-pdf');
    await expect(panel).toBeVisible();
    const pobrany = await pobierzI(page, panel.getByRole('button', { name: 'Pobierz PDF' }));
    await expect(panel.getByRole('status')).toContainText('Zapisano');
    await panel.getByRole('button', { name: 'Udostępnij PDF' }).click();
    await porownaj(page, pobrany);
    // Licznik aktywacji: `share` wywołane, póki aktywacja po kliknięciu trwa (generacja < progu).
    expect((await ostatnie(page)).aktywna).toBe(true);
    await expect(panel.getByRole('button', { name: 'Udostępnij gotowy plik' })).toHaveCount(0);
  });

  test('kosztorys: CSV i PDF', async ({ page }) => {
    const eksport = await otworzKosztorys(page);
    const przycisk = (n: string) => eksport.getByRole('button', { name: n, exact: true });
    const csv = await pobierzI(page, przycisk('Pobierz CSV: kosztorys'));
    await przycisk('Udostępnij CSV: kosztorys').click();
    await porownaj(page, csv);
    const pdf = await pobierzI(page, przycisk('Pobierz PDF'));
    await przycisk('Udostępnij PDF: kosztorys').click();
    await expect.poll(async () => (await udostepnione(page)).length).toBe(2);
    await porownaj(page, pdf);
  });

  test('lista zakupów: PDF i CSV', async ({ page }) => {
    const lista = await otworzListeZakupow(page);
    const przycisk = (n: string) => lista.getByRole('button', { name: n, exact: true });
    const pdf = await pobierzI(page, przycisk('Pobierz PDF: lista zakupów'));
    await przycisk('Udostępnij PDF: lista zakupów').click();
    await porownaj(page, pdf);
    const csv = await pobierzI(page, przycisk('Pobierz CSV: lista zakupów'));
    await przycisk('Udostępnij CSV: lista zakupów').click();
    await expect.poll(async () => (await udostepnione(page)).length).toBe(2);
    await porownaj(page, csv);
  });

  test('zdjęcie sceny 3D', async ({ page }) => {
    await otworzScene3D(page);
    const pobrane = await zrobZdjecieSceny(page);
    await page.getByRole('button', { name: 'Udostępnij zdjęcie' }).tap();
    await porownaj(page, pobrane);
  });

  test('zdjęcie z notatnika', async ({ page }) => {
    const podglad = await otworzNotatnik(page);
    const pobrane = await pobierzI(page, podglad.getByRole('button', { name: 'Pobierz zdjęcie' }));
    await podglad.getByRole('button', { name: 'Udostępnij zdjęcie' }).click();
    await porownaj(page, pobrane);
  });
});

/* ---------- anulowanie, brak API, wyłącznik ---------- */

test('AbortError: brak komunikatu błędu', async ({ page }) => {
  await podstawUdostepnianie(page, 'abort');
  await otworzDemo(page);
  await klikNaglowka(page, 'Eksport PDF');
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Udostępnij PDF' }).click();
  await expect(panel.getByRole('button', { name: 'Udostępnij PDF' })).toBeEnabled();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(await udostepnione(page)).toEqual([]);
  await expect(panel).not.toContainText('Nie udało się');
});

test('bez Web Share: brak „Udostępnij”, „Pobierz” działa', async ({ page }) => {
  await otworzDemo(page);
  expect(await page.evaluate(() => typeof navigator.canShare)).not.toBe('function');
  await klikNaglowka(page, 'Eksport PDF');
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Udostępnij PDF' })).toHaveCount(0);
  const pdf = await pobierzI(page, panel.getByRole('button', { name: 'Pobierz PDF' }));
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  // Plik projektu: zapis bez okna „Udostępnij”.
  await pobierzI(page, await przyciskNaglowka(page, 'Zapisz plik'));
  await expect(page.getByTestId('po-zapisie')).toHaveCount(0);
});

test('MOBILNE_WLACZONE = false: tylko „Pobierz”', async ({ page }) => {
  await podstawUdostepnianie(page);
  await page.addInitScript(() => {
    (window as unknown as { __PLANER_MOBILNE_WLACZONE__: boolean }).__PLANER_MOBILNE_WLACZONE__ =
      false;
  });
  await otworzDemo(page);
  await klikNaglowka(page, 'Eksport PDF');
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel.getByRole('button', { name: 'Pobierz PDF' })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Udostępnij/ })).toHaveCount(0);
  await pobierzI(page, await przyciskNaglowka(page, 'Zapisz plik'));
  await expect(page.getByTestId('po-zapisie')).toHaveCount(0);
});
