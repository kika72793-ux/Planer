import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E11-04b: odczyt planu miejscowego z mapy w panelu „Plan miejscowy / WZ” i wstawienie przez
 * `setLocalPlan`. Odpowiedzi /api/gis z fikstur (tests/fikstury/gis), żadnych prawdziwych hostów.
 */

interface Plan {
  symbol?: string;
  przeznaczenie?: string;
  uchwala?: { numer?: string; data?: string; url?: string };
  gmina?: string;
  uwaga?: string;
}
const FIKSTURY = JSON.parse(
  readFileSync('tests/fikstury/gis/mpzp-oczekiwane.json', 'utf8'),
) as Record<string, { plany: Plan[] }>;
const plany = (nazwa: string): Plan[] => (FIKSTURY[nazwa] as { plany: Plan[] }).plany;
const ZRODLA = JSON.parse(readFileSync('dane/gis/zrodla.json', 'utf8')) as {
  zrodla: { id: string; atrybucja: string }[];
};
const ZASTRZEZENIE = (ZRODLA.zrodla.find((z) => z.id === 'kimpzp')?.atrybucja ?? '').replace(
  ', pobrano {dataPobrania}',
  '',
);
const dzisiaj = () => new Date().toISOString().slice(0, 10);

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

interface Tryb {
  plany?: Plan[];
  status?: () => number;
}

async function podlacz(page: Page, tryb: Tryb = {}) {
  const adresy: string[] = [];
  const inne: string[] = [];
  page.on('request', (r) => {
    if (/\.gov\.pl/.test(new URL(r.url()).hostname)) inne.push(r.url());
  });
  await page.route('**/api/uldk**', (r) => r.fulfill({ json: DZIALKA }));
  await page.route('**/api/gis**', (r) => {
    const url = r.request().url();
    adresy.push(url);
    const usluga = new URL(url).searchParams.get('usluga');
    const status = tryb.status?.() ?? 200;
    if (status !== 200) {
      return r.fulfill({ status, json: { ok: false, blad: { kod: 'x', komunikat: 'x' } } });
    }
    if (usluga === 'mpzp-info') return r.fulfill({ json: { ok: true, plany: tryb.plany ?? [] } });
    return r.fulfill({
      status: 404,
      json: { ok: false, blad: { kod: 'nie-znaleziono', komunikat: 'x' } },
    });
  });
  return { adresy, inne };
}

async function otworz(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await doSekcji(page);
}

async function zaimportuj(page: Page) {
  const pole = page.getByLabel('Identyfikator działki');
  await pole.focus();
  await pole.fill('146501_8.0101.12');
  await page.getByRole('button', { name: 'Szukaj' }).click();
  await page.getByRole('button', { name: 'Importuj granicę' }).click();
  await expect(page.getByText('Granica zaimportowana')).toBeVisible();
}

const sekcja = (page: Page) => page.getByRole('region', { name: 'Plan miejscowy / WZ' });
const panelGeo = (page: Page) => page.getByRole('region', { name: 'Zdjęcie i teren z geoportalu' });
const odczytaj = (page: Page) =>
  panelGeo(page).getByRole('button', { name: 'Odczytaj z mapy planów' });
const doSekcji = async (page: Page) => {
  await sekcja(page).scrollIntoViewIfNeeded();
  await panelGeo(page)
    .scrollIntoViewIfNeeded({ timeout: 3000 })
    .catch(() => undefined); // przy wyłączniku panelu nie ma
};
const wynik = (page: Page) => page.getByTestId('plan-mapa-wynik');

async function zWynikiem(page: Page, tryb: Tryb) {
  const sieć = await podlacz(page, tryb);
  await otworz(page);
  await zaimportuj(page);
  await doSekcji(page);
  await odczytaj(page).click();
  return sieć;
}

test('odczyt: symbol, przeznaczenie, uchwała z odnośnikiem, zastrzeżenie; punkt = środek działki', async ({
  page,
}) => {
  const plan = plany('mpzp-info-tabela.html');
  const sieć = await zWynikiem(page, { plany: plan });
  await expect(page.getByTestId('plan-mapa-symbol')).toHaveText('1MN');
  await expect(page.getByTestId('plan-mapa-przeznaczenie')).toHaveText(
    plan[0]?.przeznaczenie ?? '',
  );
  const link = wynik(page).getByRole('link', { name: /Otwórz uchwałę/ });
  await expect(link).toHaveAttribute('href', plan[0]?.uchwala?.url ?? '');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(page.getByTestId('plan-mapa-zastrzezenie')).toHaveText(
    `${ZASTRZEZENIE}, pobrano ${dzisiaj()}`,
  );
  const zapytanie = sieć.adresy.find((a) => a.includes('usluga=mpzp-info')) ?? '';
  expect(zapytanie).toContain('e=500010.000');
  expect(zapytanie).toContain('n=400015.000');
  expect(sieć.inne).toEqual([]);
});

test('wstawienie: potwierdzenie, migawka w historii, jedna operacja i jedno Cofnij, wskaźniki zostają', async ({
  page,
}) => {
  await zWynikiem(page, { plany: plany('mpzp-info-tabela.html') });
  // istniejące ustalenia: MPZP z maks. zabudową
  await sekcja(page).getByLabel('Rodzaj ustaleń').selectOption('MPZP');
  const zabudowa = sekcja(page).getByLabel('Maks. powierzchnia zabudowy [%]');
  await zabudowa.focus();
  await zabudowa.fill('30,5');
  await zabudowa.press('Enter');
  await expect(zabudowa).toHaveValue('30,5');

  const wstaw = wynik(page).getByRole('button', { name: 'Wstaw do formularza' });
  await wstaw.click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toBeVisible();
  await expect(okno).toContainText('Uchwała Nr XII/34/2019 — teren 1MN');
  // Tab nie wychodzi z potwierdzenia
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => !!document.activeElement?.closest('[role="alertdialog"]')),
    ).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(okno).toBeHidden();
  await expect(wstaw).toBeFocused();
  await expect(sekcja(page).getByLabel('Numer uchwały / decyzji')).toHaveValue('');

  await wstaw.click();
  await okno.getByRole('button', { name: 'Wstaw do formularza' }).click();
  await expect(page.getByTestId('plan-mapa-info')).toContainText('Wstawiono do formularza');
  const numer = sekcja(page).getByLabel('Numer uchwały / decyzji');
  await expect(numer).toHaveValue('Uchwała Nr XII/34/2019 — teren 1MN');
  await expect(sekcja(page).getByLabel('Data uchwały / decyzji')).toHaveValue('2019-03-28');
  await expect(zabudowa).toHaveValue('30,5');

  // jedno Cofnij przywraca stan sprzed wstawienia (wskaźnik zostaje)
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(numer).toHaveValue('');
  await expect(zabudowa).toHaveValue('30,5');

  // migawka z etykietą
  await klikNaglowka(page, 'Historia wersji');
  await expect(page.getByRole('region', { name: 'Historia wersji' })).toContainText(
    'przed wstawieniem planu miejscowego z mapy',
  );
});

test('kilka planów: wybór i uwaga „sprawdź w gminie”', async ({ page }) => {
  await zWynikiem(page, { plany: plany('mpzp-info-dwa-plany.html') });
  await expect(page.getByTestId('plan-mapa-uwaga')).toHaveText('kilka planów — sprawdź w gminie');
  await expect(page.getByTestId('plan-mapa-symbol')).toHaveText('5MN');
  await wynik(page).getByLabel('Plan do wstawienia').selectOption('1');
  await expect(page.getByTestId('plan-mapa-symbol')).toHaveText('6ZP');
  await wynik(page).getByRole('button', { name: 'Wstaw do formularza' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Wstaw do formularza' }).click();
  await expect(sekcja(page).getByLabel('Numer uchwały / decyzji')).toHaveValue(
    'Uchwała Nr 2/2016 — teren 6ZP',
  );
});

test('brak planu: komunikat o WZ, bez przycisku wstawiania', async ({ page }) => {
  await zWynikiem(page, { plany: [] });
  await expect(page.getByTestId('plan-mapa-brak')).toHaveText(
    'W tym miejscu nie ma planu miejscowego w krajowej integracji — zapytaj w gminie o WZ',
  );
  await expect(page.getByRole('button', { name: 'Wstaw do formularza' })).toHaveCount(0);
});

test('treść z danych jest tylko tekstem (bez znaczników z HTML)', async ({ page }) => {
  await zWynikiem(page, { plany: plany('mpzp-info-zlosliwe.html') });
  await expect(page.getByTestId('plan-mapa-przeznaczenie')).toHaveText(
    plany('mpzp-info-zlosliwe.html')[0]?.przeznaczenie ?? '',
  );
  expect(await wynik(page).locator('script, img, iframe, style').count()).toBe(0);
});

test('offline po odczycie: wynik z pamięci; offline bez danych: komunikat, formularz działa ręcznie', async ({
  page,
  context,
}) => {
  await zWynikiem(page, { plany: plany('mpzp-info-tabela.html') });
  await expect(page.getByTestId('plan-mapa-symbol')).toHaveText('1MN');
  await context.setOffline(true);
  await odczytaj(page).click();
  await expect(page.getByTestId('plan-mapa-symbol')).toHaveText('1MN');
  await context.setOffline(false);
});

test('offline bez zapisanych danych: komunikat i ręczne wpisanie planu', async ({
  page,
  context,
}) => {
  await podlacz(page, { plany: [] });
  await otworz(page);
  await zaimportuj(page);
  await context.setOffline(true);
  await odczytaj(page).click();
  await expect(page.getByTestId('plan-mapa-blad')).toContainText('Brak połączenia');
  await sekcja(page).getByLabel('Rodzaj ustaleń').selectOption('WZ');
  await expect(sekcja(page).getByLabel('Numer uchwały / decyzji')).toBeVisible();
  await context.setOffline(false);
});

test('503: komunikat usługi i „Spróbuj ponownie”', async ({ page }) => {
  let dziala = false;
  await podlacz(page, {
    plany: plany('mpzp-info-tabela.html'),
    status: () => (dziala ? 200 : 503),
  });
  await otworz(page);
  await zaimportuj(page);
  await odczytaj(page).click();
  await expect(page.getByTestId('plan-mapa-blad')).toContainText(
    'Usługa geoportalu jest niedostępna',
  );
  dziala = true;
  await page
    .getByTestId('plan-mapa-blad')
    .getByRole('button', { name: 'Spróbuj ponownie' })
    .click();
  await expect(page.getByTestId('plan-mapa-symbol')).toHaveText('1MN');
});

test('działka ręczna: komunikat o imporcie, bez żądań', async ({ page }) => {
  const sieć = await podlacz(page);
  await otworz(page);
  await expect(panelGeo(page).getByTestId('plan-mapa-brak-polozenia')).toHaveText(
    'Zaimportuj granicę z ULDK, żeby odczytać plan miejscowy z mapy.',
  );
  await expect(odczytaj(page)).toHaveCount(0);
  expect(sieć.adresy).toEqual([]);
});

test('wyłącznik: brak przycisku odczytu', async ({ page }) => {
  await page.addInitScript(() => {
    (
      window as unknown as { __PLANER_GEOPORTAL_WLACZONY__: boolean }
    ).__PLANER_GEOPORTAL_WLACZONY__ = false;
  });
  await podlacz(page);
  await otworz(page);
  await expect(sekcja(page).getByLabel('Rodzaj ustaleń')).toBeVisible();
  await expect(odczytaj(page)).toHaveCount(0);
  await expect(page.getByTestId('plan-mapa-brak-polozenia')).toHaveCount(0);
});

test('telefon: cele dotyku sekcji odczytu ≥ 44 px', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await page.setViewportSize({ width: 360, height: 740 });
  await zWynikiem(page, { plany: plany('mpzp-info-dwa-plany.html') });
  await expect(wynik(page)).toBeVisible();
  const sprawdz = async (korzen: Locator) => {
    for (const p of await korzen.locator('button, select, a').all()) {
      if (!(await p.isVisible())) continue;
      await p.scrollIntoViewIfNeeded();
      const b = await p.boundingBox();
      expect(b?.height ?? 0, await p.innerText().catch(() => '')).toBeGreaterThanOrEqual(44);
    }
  };
  await sprawdz(page.getByTestId('odczyt-planu-mapa'));
});

test('teren 3D z NMT: po pobraniu w panelu „Zdjęcie i teren” scena dostaje siatkę', async ({
  page,
}) => {
  await page.route('**/api/gis**', (r) => {
    const q = new URL(r.request().url()).searchParams;
    if (q.get('usluga') === 'orto') {
      return r.fulfill({
        contentType: 'image/jpeg',
        body: readFileSync('tests/fikstury/gis/kafel-a.jpg'),
      });
    }
    const e0 = Math.round(Number(q.get('e0')) * 1000);
    const n0 = Math.round(Number(q.get('n0')) * 1000);
    const krok = Math.round(Number(q.get('krok')) * 1000);
    const [k, w] = [Number(q.get('kolumny')), Number(q.get('wiersze'))];
    const h: number[] = [];
    for (let j = 0; j < w; j++)
      for (let i = 0; i < k; i++) h.push(150_000 + (e0 + i * krok - 500_000_000) / 10);
    return r.fulfill({
      json: {
        ok: true,
        siatka: {
          e0Mm: e0,
          n0Mm: n0,
          krokMm: krok,
          kolumny: k,
          wiersze: w,
          h,
          uklad: 'PL-EVRF2007-NH',
        },
      },
    });
  });
  await page.route('**/api/uldk**', (r) => r.fulfill({ json: DZIALKA }));
  await otworz(page);
  await zaimportuj(page);
  await page
    .getByRole('region', { name: 'Zdjęcie i teren z geoportalu' })
    .getByRole('button', { name: 'Pobierz zdjęcie i teren' })
    .click();
  await expect(page.getByTestId('geoportal-roznica')).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __scena?: { terenNmt: { aktywny: boolean } } }).__scena?.terenNmt
            .aktywny,
      ),
    )
    .toBe(true);
  // zdjęcie i teren z panelu trafiają do sceny: nakładka z atrybucjami z danych (NMT, ortofotomapa)
  const tekst = (id: string) =>
    (ZRODLA.zrodla.find((z) => z.id === id)?.atrybucja ?? '').replaceAll(
      '{dataPobrania}',
      dzisiaj(),
    );
  await expect(page.getByTestId('atrybucja-geoportalu-3d')).toHaveText(
    `${tekst('nmt')} · ${tekst('orto')}`,
  );
});
