import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { dataPl } from './dataPl';
import { klikNaglowka } from './naglowek';

/*
 * E22-01c — przerwy technologiczne w panelu „Plan budowy”. Dane przerw podstawiamy przez
 * `window.__PLANER_PRZERWY__` (tylko tryb e2e, jak `__PLANER_LISTY__`): produkcyjne nie mają wartości dni.
 * Wzorzec `przerwy-plan` = `budowa-plan` + 3 przerwy z karty + rezerwa 14 dni; daty = ręczny
 * `przerwy-plan.oczekiwane.json` (niezależny skrypt).
 */

const WZORCE = new URL('../wzorcowe/', import.meta.url);
const BAZA = JSON.parse(readFileSync(new URL('budowa-plan.planer.json', WZORCE), 'utf8')) as {
  construction: Record<string, unknown>;
};
const OCZEKIWANE = JSON.parse(
  readFileSync(new URL('przerwy-plan.oczekiwane.json', WZORCE), 'utf8'),
) as {
  plan: Record<string, [string, string]>;
  bezPrzerw: Record<string, [string, string]>;
  koniecOstatniegoZRezerwa: string;
};

const OPIS = 'Przerwa fikcyjna do testu.';
const DOPISZ = 'Wpisz z karty technicznej materiału.';
const przerwa = (
  id: string,
  po: string,
  przed: string,
  reszta: object = { doUzupelnienia: DOPISZ },
) => ({
  id,
  po,
  przed,
  rodzaj: 'dojrzewanie',
  opis: OPIS,
  ...reszta,
});
const DANE = {
  wersja: '0.1.0',
  data: '2026-11-23',
  status: 'do-recenzji',
  przerwy: [
    przerwa('lawy-przed-scianami', 'lawy-fundamentowe', 'sciany-fundamentowe'),
    przerwa('plyta-przed-murami', 'plyta-posadzkowa', 'mury-parteru'),
    przerwa('strop-przed-murami-pietra', 'strop-nad-parterem', 'mury-pietra'),
    // Przerwa z danych (ze źródłem): 0 dni nie zmienia harmonogramu.
    przerwa('wykopy-przed-lawami', 'wykopy', 'lawy-fundamentowe', {
      dni: 0,
      zrodla: [{ opis: 'Karta fikcyjna', url: 'https://example.com/karta', dostep: '2026-11-23' }],
    }),
  ],
};
const KARTA = (days: number) => ({ days, sheet: { url: 'https://example.com/karta.pdf' } });
const Z_KART = {
  'lawy-przed-scianami': KARTA(10),
  'plyta-przed-murami': KARTA(14),
  'strop-przed-murami-pietra': KARTA(7),
};

const projekt = (construction: Record<string, unknown>) =>
  JSON.stringify({ ...BAZA, construction: { ...BAZA.construction, ...construction } });

async function start(page: Page, plik: string, dzien = '2027-06-19', pref?: unknown) {
  await page.clock.setFixedTime(new Date(`${dzien}T10:00:00`));
  await page.addInitScript(
    ([dane, p]) => {
      (window as unknown as Record<string, unknown>).__PLANER_PRZERWY__ = { dane };
      if (p !== null && localStorage.getItem('planer-dzialki:funkcje') === null)
        localStorage.setItem('planer-dzialki:funkcje', JSON.stringify(p));
    },
    [DANE, pref ?? null] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'przerwy-plan.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(plik),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const plan = (page: Page) => page.getByTestId('plan-budowy');
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ }).click();
const zakres = ([a, b]: [string, string]) => `${a} — ${b}`;

async function otworzKrok(page: Page, etap: string, krok: string) {
  const e = plan(page).getByTestId(`etap-${etap}`);
  const przycisk = e.getByRole('button').first();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  const k = plan(page).getByTestId(`krok-${krok}`);
  const naglowek = k.getByRole('button').first();
  if ((await naglowek.getAttribute('aria-expanded')) !== 'true') await naglowek.click();
  return k;
}

async function zapisany(page: Page) {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as {
    construction: {
      steps: Record<string, { planStart?: string; planEnd?: string }>;
      gaps?: Record<string, unknown>;
      weatherReserve?: number;
    };
  };
}

test('przerwy z karty i rezerwa: daty kroków = oczekiwane', async ({ page }) => {
  await start(page, projekt({ gaps: Z_KART, weatherReserve: 14 }));
  const sciany = await otworzKrok(page, 'stan-zero', 'sciany-fundamentowe');
  await expect(sciany.getByTestId('plan-kroku')).toContainText(
    zakres(OCZEKIWANE.plan['sciany-fundamentowe'] as [string, string]),
  );
  // Przerwa z danych bez wartości dni w projekcie ma wartość z karty i odnośnik https.
  const wiersz = sciany.getByTestId('przerwa-lawy-przed-scianami');
  await expect(wiersz.getByTestId('przerwa-wartosc')).toContainText('10 dni');
  await expect(wiersz.getByRole('link', { name: 'karta techniczna' })).toHaveAttribute(
    'href',
    'https://example.com/karta.pdf',
  );
  const lawy = await otworzKrok(page, 'stan-zero', 'lawy-fundamentowe');
  await expect(lawy.getByTestId('przerwa-wykopy-przed-lawami')).toContainText('Karta fikcyjna');
  for (const [etap, id] of [
    ['stan-surowy-otwarty', 'mury-parteru'],
    ['stan-surowy-otwarty', 'mury-pietra'],
  ] as const) {
    const k = await otworzKrok(page, etap, id);
    await expect(k.getByTestId('plan-kroku')).toContainText(
      zakres(OCZEKIWANE.plan[id] as [string, string]),
    );
  }
  // Rezerwa wydłuża koniec ostatniego kroku, nie przesuwa jego startu.
  const ostatni = await otworzKrok(page, 'przeprowadzka-meble', 'gwarancje-i-przeglady');
  await expect(ostatni.getByTestId('plan-kroku')).toContainText(
    zakres([
      (OCZEKIWANE.plan['gwarancje-i-przeglady'] as [string, string])[0],
      OCZEKIWANE.koniecOstatniegoZRezerwa,
    ]),
  );
  // Rezerwa jest widoczna w podsumowaniu i wliczona w koniec planu.
  const koniec = OCZEKIWANE.koniecOstatniegoZRezerwa;
  await expect(page.getByTestId('rezerwa-podsumowanie')).toContainText('14 dni');
  await expect(page.getByTestId('rezerwa-podsumowanie')).toContainText(
    `Koniec planu: ${dataPl(koniec)}`,
  );
});

test('wpisanie przerwy z karty przesuwa krok, jedno „Cofnij” przywraca', async ({ page }) => {
  await start(page, projekt({}));
  const sciany = await otworzKrok(page, 'stan-zero', 'sciany-fundamentowe');
  const daty = sciany.getByTestId('plan-kroku');
  await expect(daty).toContainText(
    zakres(OCZEKIWANE.bezPrzerw['sciany-fundamentowe'] as [string, string]),
  );
  const wiersz = sciany.getByTestId('przerwa-lawy-przed-scianami');
  await expect(wiersz.getByTestId('przerwa-brak')).toContainText(
    'brak danych — wpisz z karty technicznej',
  );

  const przycisk = wiersz.getByRole('button', { name: /^Wpisz z karty/ });
  if ((page.viewportSize()?.width ?? 1000) < 640) {
    expect((await przycisk.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  await przycisk.click();
  await wiersz.getByLabel(/^Dni przerwy z karty/).fill('1,5');
  await wiersz.getByRole('button', { name: 'Zapisz przerwę' }).click();
  await expect(wiersz.getByRole('alert')).toContainText('całkowitą');
  await wiersz.getByLabel(/^Dni przerwy z karty/).fill('10');
  await wiersz.getByLabel(/^Adres karty/).fill('http://example.com/karta.pdf');
  await wiersz.getByRole('button', { name: 'Zapisz przerwę' }).click();
  await expect(wiersz.getByRole('alert')).toContainText('https://');
  await wiersz.getByLabel(/^Adres karty/).fill('https://example.com/karta.pdf');
  await wiersz.getByLabel(/^Notatka do karty/).fill('beton C25/30');
  await wiersz.getByRole('button', { name: 'Zapisz przerwę' }).click();

  await expect(wiersz.getByTestId('przerwa-wartosc')).toContainText('10 dni');
  await expect(wiersz.getByTestId('przerwa-wartosc')).toContainText('beton C25/30');
  await expect(daty).toContainText(
    zakres(OCZEKIWANE.plan['sciany-fundamentowe'] as [string, string]),
  );
  expect((await zapisany(page)).construction.gaps).toEqual({
    'lawy-przed-scianami': {
      days: 10,
      sheet: { url: 'https://example.com/karta.pdf', note: 'beton C25/30' },
    },
  });

  await cofnij(page);
  await expect(daty).toContainText(
    zakres(OCZEKIWANE.bezPrzerw['sciany-fundamentowe'] as [string, string]),
  );
  await expect(wiersz.getByTestId('przerwa-brak')).toBeVisible();
});

test('ręczna data łamiąca przerwę → ostrzeżenie przy kroku i na osi czasu', async ({ page }) => {
  // Koniec ław 2028-06-12 + 10 dni = 2028-06-22; „w trakcie” ustawia start na dzisiaj (2028-06-14).
  await start(page, projekt({ gaps: Z_KART }), '2028-06-14');
  const sciany = await otworzKrok(page, 'stan-zero', 'sciany-fundamentowe');
  await expect(sciany.getByTestId('ostrzezenie-przerwy')).toHaveCount(0);
  await sciany.getByLabel(/^Status:/).selectOption('doing');
  await expect(sciany.getByTestId('ostrzezenie-przerwy')).toContainText('przerwy technologicznej');
  await expect(plan(page).getByTestId('ostrzezenia-planu')).toContainText(
    'przerwy technologicznej',
  );
  await plan(page).getByRole('button', { name: 'Pokaż oś czasu' }).click();
  await plan(page).getByTestId('wiersz-etapu').filter({ hasText: 'Stan zero' }).first().click();
  await expect(
    plan(page).locator('[data-testid="wiersz-kroku"][data-id="sciany-fundamentowe"]'),
  ).toHaveAttribute('aria-label', /łamie przerwę technologiczną/);
});

test('przerwa z karty po „Zaplanuj od daty”: podpowiedź i „Zaplanuj ponownie” (jedno „Cofnij”)', async ({
  page,
}) => {
  await start(page, projekt({}));
  await expect(page.getByTestId('podpowiedz-zaplanuj-ponownie')).toHaveCount(0);
  await plan(page).getByRole('button', { name: 'Zaplanuj od daty' }).click();
  const przed = (await zapisany(page)).construction.steps;
  expect(przed['sciany-fundamentowe']?.planStart).toBe(
    (OCZEKIWANE.bezPrzerw['sciany-fundamentowe'] as [string, string])[0],
  );
  const sciany = await otworzKrok(page, 'stan-zero', 'sciany-fundamentowe');
  const wiersz = sciany.getByTestId('przerwa-lawy-przed-scianami');
  // Brak danych: tekst z danych i informacja, że plan liczy bez przerwy.
  await expect(wiersz.getByTestId('przerwa-brak')).toContainText(DOPISZ);
  await expect(wiersz.getByTestId('przerwa-brak')).toContainText('bez tej przerwy');
  await wiersz.getByRole('button', { name: /^Wpisz z karty/ }).click();
  await wiersz.getByLabel(/^Dni przerwy z karty/).fill('10');
  await wiersz.getByLabel(/^Notatka do karty/).fill('sama notatka');
  await wiersz.getByRole('button', { name: 'Zapisz przerwę' }).click();
  await expect(wiersz.getByRole('alert')).toContainText('adresem karty');
  await wiersz.getByLabel(/^Notatka do karty/).fill('');
  await wiersz.getByRole('button', { name: 'Zapisz przerwę' }).click();
  const podpowiedz = page.getByTestId('podpowiedz-zaplanuj-ponownie');
  await expect(podpowiedz).toBeVisible();
  // Daty zapisane jeszcze stare.
  expect((await zapisany(page)).construction.steps['sciany-fundamentowe']?.planStart).toBe(
    (OCZEKIWANE.bezPrzerw['sciany-fundamentowe'] as [string, string])[0],
  );
  await podpowiedz.getByRole('button', { name: 'Zaplanuj ponownie' }).click();
  await expect(podpowiedz).toHaveCount(0);
  expect((await zapisany(page)).construction.steps['sciany-fundamentowe']?.planStart).toBe(
    (OCZEKIWANE.plan['sciany-fundamentowe'] as [string, string])[0],
  );
  await cofnij(page);
  expect((await zapisany(page)).construction.steps['sciany-fundamentowe']?.planStart).toBe(
    (OCZEKIWANE.bezPrzerw['sciany-fundamentowe'] as [string, string])[0],
  );
});

test('rezerwa pogodowa: wpis, podsumowanie, „Cofnij”', async ({ page }) => {
  await start(page, projekt({}));
  const rezerwa = page.getByTestId('rezerwa-pogodowa');
  await expect(page.getByTestId('rezerwa-podsumowanie')).toContainText('Bez rezerwy pogodowej');
  await rezerwa.getByLabel('Rezerwa pogodowa (dni)').fill('abc');
  await rezerwa.getByLabel('Rezerwa pogodowa (dni)').press('Enter');
  await expect(rezerwa.getByRole('alert')).toContainText('całkowitą');
  await rezerwa.getByLabel('Rezerwa pogodowa (dni)').fill('14');
  await rezerwa.getByLabel('Rezerwa pogodowa (dni)').press('Enter');
  await expect(page.getByTestId('rezerwa-podsumowanie')).toContainText('14 dni');
  await expect(page.getByTestId('rezerwa-podsumowanie')).toContainText('Koniec planu: ');
  expect((await zapisany(page)).construction.weatherReserve).toBe(14);
  await cofnij(page);
  await expect(page.getByTestId('rezerwa-podsumowanie')).toContainText('Bez rezerwy pogodowej');
});

test('„Zaplanuj od daty” liczy przerwy', async ({ page }) => {
  await start(page, projekt({ gaps: Z_KART, weatherReserve: 14 }));
  await plan(page).getByRole('button', { name: 'Zaplanuj od daty' }).click();
  const kroki = (await zapisany(page)).construction.steps;
  for (const id of ['sciany-fundamentowe', 'mury-parteru', 'mury-pietra']) {
    expect(kroki[id]?.planStart).toBe((OCZEKIWANE.plan[id] as [string, string])[0]);
  }
  // Rezerwa nie jest zapisana w datach kroków (harmonogram dolicza ją sam).
  expect(kroki['gwarancje-i-przeglady']?.planEnd).toBe(
    (OCZEKIWANE.plan['gwarancje-i-przeglady'] as [string, string])[1],
  );
  await cofnij(page);
  expect(Object.keys((await zapisany(page)).construction.steps)).toHaveLength(0);
});

test('wyłączone „Przerwy”: brak sekcji, plik bez zmian, daty dalej z przerwami', async ({
  page,
}) => {
  const wejscie = projekt({ gaps: Z_KART, weatherReserve: 14 });
  await start(page, wejscie, '2027-06-19', { v: 1, wyl: ['przerwy'] });
  const sciany = await otworzKrok(page, 'stan-zero', 'sciany-fundamentowe');
  await expect(sciany.getByTestId('plan-kroku')).toContainText(
    zakres(OCZEKIWANE.plan['sciany-fundamentowe'] as [string, string]),
  );
  await expect(page.getByTestId('przerwy-kroku')).toHaveCount(0);
  await expect(page.getByTestId('rezerwa-pogodowa')).toHaveCount(0);
  const po = (await zapisany(page)).construction;
  const przed = (JSON.parse(wejscie) as { construction: typeof po }).construction;
  expect(po.gaps).toEqual(przed.gaps);
  expect(po.weatherReserve).toBe(14);
});

test('suwak budowy w 3D liczy daty z przerwami i rezerwą jak panel planu (E22-01d)', async ({
  page,
}) => {
  await start(page, projekt({ gaps: Z_KART, weatherReserve: 14 }));
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const suwak = page.getByRole('slider', { name: 'Dzień budowy' });
  await expect(suwak).toBeVisible();
  // Koniec zakresu suwaka = koniec planu z rezerwą (to samo, co pokazuje panel planu).
  await expect(suwak).toHaveAttribute('data-do', OCZEKIWANE.koniecOstatniegoZRezerwa);
});

test('suwak budowy bez przerw i rezerwy: zakres jak dotąd (E22-01d)', async ({ page }) => {
  await start(page, projekt({}));
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const suwak = page.getByRole('slider', { name: 'Dzień budowy' });
  await expect(suwak).toBeVisible();
  const koniec = (OCZEKIWANE.bezPrzerw['gwarancje-i-przeglady'] as [string, string])[1];
  await expect(suwak).toHaveAttribute('data-do', koniec);
});

/*
 * E22-01d (część 3): bryła 3D na dany dzień liczy harmonogram z przerwami tak samo jak suwak. Bez
 * przerwy krok „mury parteru” zaczyna się w dniu D; z przerwą po płycie (14 dni) jeszcze nie,
 * więc bryła na dzień D jest taka sama jak na dzień poprzedzający ten krok bez przerwy.
 */
async function brylaNaDzien(page: Page, dzien: string) {
  const suwak = page.getByRole('slider', { name: 'Dzień budowy' });
  await expect(suwak).toBeVisible();
  const od = (await suwak.getAttribute('data-od')) as string;
  const min = Number(await suwak.getAttribute('min'));
  const numer = min + Math.round((Date.parse(dzien) - Date.parse(od)) / 86_400_000);
  await suwak.evaluate((el, n) => {
    const wejscie = el as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(wejscie, n);
    wejscie.dispatchEvent(new Event('input', { bubbles: true }));
  }, numer);
  await expect(suwak).toHaveAttribute('data-dzien', dzien);
  // Siatka sceny zmienia się w efekcie po zatwierdzeniu widoku — chwila na ustabilizowanie.
  await page.waitForTimeout(500);
  return page.evaluate(
    () =>
      (window as unknown as { __scena?: { budowa: unknown } }).__scena?.budowa as {
        aktywna: boolean;
        domy: Record<string, { czesci: string[]; trojkaty: number }>;
      },
  );
}

test('bryła 3D na dzień zgodna z suwakiem przy wpisanej przerwie (E22-01d)', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Siatka sceny sprawdzana na desktopie.');
  const poczatekMurow = (OCZEKIWANE.bezPrzerw['mury-parteru'] as [string, string])[0];
  const przesun = (d: string, dni: number) =>
    new Date(Date.parse(d) + dni * 86_400_000).toISOString().slice(0, 10);
  // Pięć dni po początku murów (bez przerwy mury już rosną; z przerwą 14 dni jeszcze nie).
  const dzienScian = przesun(poczatekMurow, 5);
  const dzienPrzedScianami = przesun(poczatekMurow, -1);

  await start(page, projekt({}));
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await page.waitForFunction(
    () => (window as unknown as { __scena?: unknown }).__scena !== undefined,
  );
  const bezPrzerwy = await brylaNaDzien(page, dzienScian);
  const bezPrzerwyPrzed = await brylaNaDzien(page, dzienPrzedScianami);
  // Sam początek kroku „mury parteru” zmienia bryłę (inaczej test niczego nie dowodzi).
  expect(bezPrzerwy.domy).not.toEqual(bezPrzerwyPrzed.domy);

  const druga = await (await browser.newContext()).newPage();
  await start(druga, projekt({ gaps: Z_KART }));
  await druga.getByRole('button', { name: '3D', exact: true }).click();
  await druga.waitForFunction(
    () => (window as unknown as { __scena?: unknown }).__scena !== undefined,
  );
  const zPrzerwa = await brylaNaDzien(druga, dzienScian);
  // Przerwa opóźnia ściany: w dniu D bryła jest jeszcze taka, jak przed krokiem.
  expect(zPrzerwa.domy).toEqual(bezPrzerwyPrzed.domy);
  expect(zPrzerwa.domy).not.toEqual(bezPrzerwy.domy);
});
