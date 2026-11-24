import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E11-02c: panel „Zdjęcie i teren z geoportalu”. Odpowiedzi /api/gis z fikstur (tests/fikstury/gis),
 * żadnych prawdziwych hostów — przeglądarka nie łączy się z *.gov.pl (nasłuch `request`).
 */

const KAFEL = readFileSync('tests/fikstury/gis/kafel-a.jpg');
const ZRODLA = JSON.parse(readFileSync('dane/gis/zrodla.json', 'utf8')) as {
  zrodla: { id: string; atrybucja: string }[];
};
const atrybucja = (id: string, data: string) =>
  (ZRODLA.zrodla.find((z) => z.id === id)?.atrybucja ?? '').replaceAll('{dataPobrania}', data);
const dzisiaj = () => new Date().toISOString().slice(0, 10);

// Działka z ULDK 20 × 30 m (EPSG:2180, południk osiowy PL-1992 — bez zbieżności południków).
const DZIALKA = {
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

/** NMT: płaszczyzna rosnąca o 10 % na wschód (100 mm na 1 m), 150 m n.p.m. przy E = 500 000 m. */
function nmt(url: string) {
  const q = new URL(url).searchParams;
  const e0 = Math.round(Number(q.get('e0')) * 1000);
  const n0 = Math.round(Number(q.get('n0')) * 1000);
  const krok = Math.round(Number(q.get('krok')) * 1000);
  const kolumny = Number(q.get('kolumny'));
  const wiersze = Number(q.get('wiersze'));
  const h: number[] = [];
  for (let j = 0; j < wiersze; j++) {
    for (let i = 0; i < kolumny; i++) h.push(150_000 + (e0 + i * krok - 500_000_000) / 10);
  }
  return {
    ok: true,
    siatka: { e0Mm: e0, n0Mm: n0, krokMm: krok, kolumny, wiersze, h, uklad: 'PL-EVRF2007-NH' },
  };
}

interface Tryb {
  /** Status dla zapytań o kafle (domyślnie 200). */
  orto?: (nr: number) => number;
  nmt?: () => number;
  naglowki?: Record<string, string>;
  /** Wstrzymuje odpowiedzi do rozwiązania obietnicy. */
  bramka?: Promise<void>;
}

async function podlacz(page: Page, tryb: Tryb = {}) {
  const zadania: string[] = [];
  const inne: string[] = [];
  page.on('request', (r) => {
    if (/\.gov\.pl/.test(new URL(r.url()).hostname)) inne.push(r.url());
  });
  let nrKafla = 0;
  await page.route('**/api/uldk**', (r) => r.fulfill({ json: DZIALKA }));
  await page.route('**/api/gis**', async (r: Route) => {
    const url = r.request().url();
    zadania.push(url);
    if (tryb.bramka) await tryb.bramka;
    const orto = new URL(url).searchParams.get('usluga') === 'orto';
    const status = orto ? (tryb.orto?.(++nrKafla) ?? 200) : (tryb.nmt?.() ?? 200);
    if (status !== 200) {
      return r.fulfill({
        status,
        headers: tryb.naglowki ?? {},
        json: { ok: false, blad: { kod: 'usluga-niedostepna', komunikat: 'x' } },
      });
    }
    return orto
      ? r.fulfill({ contentType: 'image/jpeg', body: KAFEL })
      : r.fulfill({ json: nmt(url) });
  });
  return { zadania, inne };
}

async function otworz(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

async function zaimportuj(page: Page) {
  const pole = page.getByLabel('Identyfikator działki');
  await pole.focus();
  await pole.fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await page.getByRole('button', { name: 'Importuj granicę' }).click();
  await expect(page.getByText('Granica zaimportowana')).toBeVisible();
}

const panel = (page: Page) => page.getByRole('region', { name: 'Zdjęcie i teren z geoportalu' });
const pobierz = (page: Page) =>
  panel(page).getByRole('button', { name: 'Pobierz zdjęcie i teren' });
const odswiez = (page: Page) =>
  panel(page).getByRole('button', { name: 'Odśwież zdjęcie i teren' });

async function zZdjeciem(page: Page, tryb: Tryb = {}) {
  const sieć = await podlacz(page, tryb);
  await otworz(page);
  await zaimportuj(page);
  await pobierz(page).click();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
  return sieć;
}

async function zapiszTekst(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}

test('import z ULDK, pobranie: zdjęcie pod granicą, warstwice, atrybucja, liczby terenu', async ({
  page,
}) => {
  const pole0 = await podlacz(page);
  await otworz(page);
  await zaimportuj(page);
  const plikPrzed = await zapiszTekst(page);

  await pobierz(page).click();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
  await expect(page.getByTestId('warstwica').first()).toBeAttached();
  await expect(page.getByTestId('geoportal-opis-stanu')).toHaveText(`Pobrano dnia ${dzisiaj()}`);

  // Zdjęcie leży pod granicą działki w stosie rzutu.
  const kolejnosc = await page.evaluate(() => {
    const z = document.querySelector('[data-testid="geoportal-zdjecie"]');
    const g = document.querySelector('[data-testid="dzialka"]');
    return !!z && !!g && !!(z.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(kolejnosc).toBe(true);

  // Atrybucja: pełny tekst z danych, zawsze przy widocznej warstwie.
  const wiersze = page.getByTestId('geoportal-atrybucja-wiersz');
  const tekst = async () => (await wiersze.allTextContents()).join(' ');
  expect(await tekst()).toBe(`${atrybucja('orto', dzisiaj())} ${atrybucja('nmt', dzisiaj())}`);

  // Liczby terenu: różnica 20 m × 10 % = 2,00 m; spadek 10 %, teren opada na zachód.
  await expect(page.getByTestId('geoportal-roznica')).toContainText(
    'Różnica wysokości w działce: 2,00 m',
  );
  await expect(page.getByTestId('geoportal-spadek')).toHaveText(
    'Spadek średni 10,00 %, największy 10,00 %; teren opada w kierunku: zachód',
  );

  // Przełączniki.
  await panel(page).getByLabel('Warstwice').uncheck();
  await expect(page.getByTestId('geoportal-warstwice')).toHaveCount(0);
  expect(await tekst()).toBe(atrybucja('orto', dzisiaj()));
  await panel(page).getByLabel('Warstwice').check();
  await expect(page.getByTestId('warstwica').first()).toBeAttached();
  await panel(page).getByLabel('Ortofotomapa').uncheck();
  await expect(page.getByTestId('geoportal-mozaika')).toHaveCount(0);
  expect(await tekst()).toBe(atrybucja('nmt', dzisiaj()));
  await panel(page).getByLabel('Ortofotomapa').check();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();

  // Przezroczystość zdjęcia (klawiatura).
  const suwak = panel(page).getByLabel('Przezroczystość zdjęcia');
  await suwak.focus();
  await suwak.press('Home');
  await expect(page.getByTestId('geoportal-mozaika')).toHaveAttribute('opacity', '0');
  await suwak.press('End');
  await expect(page.getByTestId('geoportal-mozaika')).toHaveAttribute('opacity', '1');

  // Bez żądań do usług GUGiK, tylko /api/gis.
  expect(pole0.inne).toEqual([]);
  expect(pole0.zadania.length).toBeGreaterThan(0);

  // Projekt bez zmian: plik bajt w bajt, jedno Cofnij cofa import (brak operacji z geoportalu).
  expect(await zapiszTekst(page)).toBe(plikPrzed);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByTestId('pole-dzialki')).not.toContainText('600,00 m²');
});

test('przerwanie pobierania: komunikat, brak warstw, można pobrać ponownie', async ({ page }) => {
  let zwolnij: () => void = () => undefined;
  const bramka = new Promise<void>((ok) => (zwolnij = ok));
  await podlacz(page, { bramka });
  await otworz(page);
  await zaimportuj(page);
  await pobierz(page).click();
  await expect(page.getByTestId('geoportal-postep')).toContainText('Pobieranie');
  await panel(page).getByRole('button', { name: 'Przerwij pobieranie' }).click();
  await expect(panel(page).getByText('Pobieranie przerwane.')).toBeVisible();
  await expect(page.getByTestId('geoportal-mozaika')).toHaveCount(0);
  await expect(pobierz(page)).toBeEnabled();
  zwolnij();
});

test('offline po pobraniu: zdjęcie i teren z pamięci z napisem o dacie', async ({
  page,
  context,
}) => {
  const sieć = await zZdjeciem(page);
  const zapytania = sieć.zadania.length;
  await context.setOffline(true);
  await odswiez(page).click();
  await expect(page.getByTestId('geoportal-opis-stanu')).toHaveText(
    `Offline — pokazuję zapisane dane z dnia ${dzisiaj()}`,
  );
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
  await expect(page.getByTestId('warstwica').first()).toBeAttached();
  expect(sieć.zadania.length).toBe(zapytania);
  await context.setOffline(false);
});

test('offline bez zapisanych danych: komunikat i „Spróbuj ponownie” po powrocie sieci', async ({
  page,
  context,
}) => {
  await podlacz(page);
  await otworz(page);
  await zaimportuj(page);
  await context.setOffline(true);
  await pobierz(page).click();
  await expect(page.getByTestId('geoportal-blad')).toContainText(
    'Brak połączenia — zdjęcie i teren pobierzesz, gdy wróci sieć',
  );
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
  await expect(page.getByTestId('geoportal-blad')).toHaveCount(0);
});

test('503: komunikat usługi, rysowanie i edycja działają, ponowienie po naprawie', async ({
  page,
}) => {
  let dziala = false;
  await podlacz(page, { orto: () => (dziala ? 200 : 503), nmt: () => (dziala ? 200 : 503) });
  await otworz(page);
  await zaimportuj(page);
  await pobierz(page).click();
  const blad = page.getByTestId('geoportal-blad');
  await expect(blad).toContainText(
    'Usługa geoportalu jest niedostępna — spróbuj później; projekt działa bez zdjęcia i terenu',
  );
  await expect(page.getByTestId('geoportal-zdjecie')).toHaveCount(0);

  await page.getByRole('button', { name: /^Dodaj: garaż/ }).click();
  await expect(page.locator('[aria-label="Obiekty"] [data-obiekt-id="garaz-1"]')).toBeVisible();

  dziala = true;
  await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
  await expect(blad).toHaveCount(0);
});

test('429: komunikat z czasem oczekiwania', async ({ page }) => {
  await podlacz(page, { orto: () => 429, nmt: () => 429, naglowki: { 'Retry-After': '9' } });
  await otworz(page);
  await zaimportuj(page);
  await pobierz(page).click();
  await expect(page.getByTestId('geoportal-blad')).toContainText(
    'Zbyt wiele zapytań — spróbuj za 9 s',
  );
  await expect(page.getByRole('button', { name: 'Spróbuj ponownie' })).toBeVisible();
});

test('częściowa awaria: dwa kafle 503 → luki z napisem i komunikat, teren jest', async ({
  page,
}) => {
  await podlacz(page, { orto: (nr) => (nr <= 2 ? 503 : 200) });
  await otworz(page);
  await zaimportuj(page);
  await pobierz(page).click();
  await expect(page.getByTestId('geoportal-komunikat').first()).toContainText(
    /Brakuje 2 z \d+ kafli zdjęcia/,
  );
  await expect(page.getByTestId('geoportal-luka-napis')).toHaveCount(2);
  await expect(page.getByTestId('geoportal-luka-napis').first()).toHaveText('Brak zdjęcia');
  await expect(page.getByTestId('geoportal-roznica')).toBeVisible();
});

test('wyczyść pamięć map: potwierdzenie, Esc anuluje, po zgodzie dane znikają i offline nie wracają', async ({
  page,
  context,
}) => {
  await zZdjeciem(page);
  const zajetosc = page.getByTestId('geoportal-zajetosc');
  await expect(zajetosc).not.toContainText('wpisów: 0');
  await expect(zajetosc).not.toContainText('sprawdzam');

  const wyczysc = panel(page).getByRole('button', { name: 'Wyczyść pamięć map' });
  await wyczysc.click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toBeVisible();
  await expect(okno.getByRole('button', { name: 'Anuluj' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(okno).toBeHidden();
  await expect(wyczysc).toBeFocused();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();

  await wyczysc.click();
  await okno.getByRole('button', { name: 'Wyczyść pamięć map' }).click();
  await expect(panel(page).getByText('Pamięć map wyczyszczona.')).toBeVisible();
  await expect(zajetosc).toContainText('wpisów: 0');
  await expect(page.getByTestId('geoportal-zdjecie')).toHaveCount(0);

  // Bez pamięci i bez sieci danych nie ma.
  await context.setOffline(true);
  await pobierz(page).click();
  await expect(page.getByTestId('geoportal-blad')).toContainText('Brak połączenia');
  await context.setOffline(false);
});

test('działka ręczna: komunikat o imporcie z ULDK, bez żądań, odnośnik do wyszukiwania', async ({
  page,
}) => {
  const sieć = await podlacz(page);
  await otworz(page);
  await expect(
    panel(page).getByText('Zaimportuj granicę z ULDK, żeby pobrać zdjęcie i teren.'),
  ).toBeVisible();
  await expect(pobierz(page)).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Przejdź do wyszukiwania działki' }).click();
  await expect(page.getByLabel('Identyfikator działki')).toBeFocused();
  expect(sieć.zadania).toEqual([]);
});

test('zmiana działki usuwa zdjęcie starej działki', async ({ page }) => {
  await zZdjeciem(page);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByTestId('geoportal-zdjecie')).toHaveCount(0);
  await expect(page.getByTestId('geoportal-brak-polozenia')).toBeVisible();
});

test('wyłącznik GEOPORTAL_WLACZONY = false: brak sekcji i przycisku', async ({ page }) => {
  await page.addInitScript(() => {
    (
      window as unknown as { __PLANER_GEOPORTAL_WLACZONY__: boolean }
    ).__PLANER_GEOPORTAL_WLACZONY__ = false;
  });
  const sieć = await podlacz(page);
  await otworz(page);
  await expect(page.getByTestId('wybor-podkladu')).toBeAttached();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pobierz zdjęcie i teren' })).toHaveCount(0);
  expect(sieć.zadania).toEqual([]);
});

test('telefon: cele dotyku sekcji ≥ 44 px, bez przewijania poziomego od 360 px', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await page.setViewportSize({ width: 360, height: 740 });
  await zZdjeciem(page);
  const sprawdz = async (korzen: Locator) => {
    for (const p of await korzen.locator('button, label:has(input)').all()) {
      if (!(await p.isVisible())) continue;
      await p.scrollIntoViewIfNeeded();
      const b = await p.boundingBox();
      expect(b?.height ?? 0, await p.innerText().catch(() => '')).toBeGreaterThanOrEqual(44);
    }
  };
  await sprawdz(panel(page));
  const szerokosc = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(szerokosc[0]).toBeLessThanOrEqual(szerokosc[1] ?? 0);
});

test('po imporcie z ULDK: przycisk „Pobierz zdjęcie i teren” przy wyniku wyszukiwania uruchamia pobranie', async ({
  page,
}) => {
  await podlacz(page);
  await otworz(page);
  await zaimportuj(page);
  // przycisk stoi tuż pod komunikatem o imporcie (nie ten z panelu „Zdjęcie i teren”)
  const wejscie = page
    .getByText('Granica zaimportowana')
    .locator('xpath=following-sibling::button[normalize-space()="Pobierz zdjęcie i teren"]');
  await expect(wejscie).toBeVisible();
  const b = await wejscie.boundingBox();
  expect(b?.height ?? 0).toBeGreaterThanOrEqual(44);
  await wejscie.click();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
  await expect(page.getByTestId('geoportal-roznica')).toBeVisible();
});
