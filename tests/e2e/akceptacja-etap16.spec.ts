import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E16-05 — test akceptacyjny etapu 16 (desktop + telefon) na wzorcu `budowa-dom-pietrowy`:
 * plan → zaplanuj → status → oś czasu → 3D na dzień → wpis ze zdjęciem → zapis i odczyt bez zmian →
 * cofnij; plus budżet JS startowego ≤ 490 kB. „Dziś” = 2027-09-15 (zegar zamrożony).
 */

const NAZWA = 'budowa-dom-pietrowy';
const WZORZEC = JSON.parse(
  readFileSync(new URL(`../wzorcowe/${NAZWA}.planer.json`, import.meta.url), 'utf8'),
) as Record<string, unknown>;
const OCZEKIWANE = JSON.parse(
  readFileSync(new URL(`../wzorcowe/${NAZWA}.oczekiwane.json`, import.meta.url), 'utf8'),
) as {
  start: string;
  dzis: string;
  pominiety: string;
  plan: Record<string, [string, string]>;
  zPustegoStanu: {
    plan: Record<string, [string, string]>;
    dni: { dzien: string; opis: string; etapId: string; czesci: string[] }[];
  };
};

/** Najmniejszy poprawny PNG (1 × 1 px). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

interface Zapisany {
  construction?: {
    start?: string;
    steps: Record<string, { status: string; planStart?: string; planEnd?: string }>;
    journal: { id: string; text: string; photos: string[] }[];
    contractors: unknown[];
  };
}
interface Hak {
  budowa: { aktywna: boolean; etapId: string | null; czesci: string[] };
}
type OknoZHakiem = { __scena?: Hak };

/** Dom ze wzorca bez stanu budowy — plan powstaje w teście („Utwórz plan” → „Zaplanuj od daty”). */
const BEZ_PLANU = (() => {
  const kopia = structuredClone(WZORZEC);
  delete kopia.construction;
  delete kopia.checklist;
  return JSON.stringify(kopia);
})();

const plan = (page: Page) => page.getByTestId('plan-budowy');
const notatnik = (page: Page) => page.getByTestId('notatnik-budowy');
const wpisy = (page: Page) => notatnik(page).getByTestId('wpis');
const suwak = (page: Page) => page.getByRole('slider', { name: 'Dzień budowy' });
const budowa = (page: Page) =>
  page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.budowa);

const numerDnia = (d: string) => {
  const [r, m, dz] = d.split('-').map(Number) as [number, number, number];
  return Date.UTC(r, m - 1, dz) / 86_400_000;
};

async function wczytajPlik(page: Page, nazwa: string, tresc: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: nazwa,
    mimeType: 'application/json',
    buffer: Buffer.from(tresc),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapisz(page: Page, rodo = true): Promise<{ tekst: string; dane: Zapisany }> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  // Plik ma wykonawców i notatnik (także w historii zmian): najpierw potwierdzenie RODO (W2).
  // Plik bez danych osobowych (sam plan) zapisuje się od razu — `rodo = false`.
  const okno = page.getByRole('alertdialog');
  if (rodo) {
    await expect(okno).toBeVisible();
    await okno.getByRole('button', { name: 'Zapisz plik' }).click();
  }
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return { tekst, dane: JSON.parse(tekst) as Zapisany };
}

/** Rozwija etap, a w nim krok. */
async function otworzKrok(page: Page, etap: string, krok: string) {
  const e = plan(page).getByTestId(`etap-${etap}`);
  const przycisk = e.getByRole('button').first();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  const k = plan(page).getByTestId(`krok-${krok}`);
  const naglowek = k.getByRole('button').first();
  if ((await naglowek.getAttribute('aria-expanded')) !== 'true') await naglowek.click();
  return k;
}

test('plan → zaplanuj → status → oś czasu → 3D na dzień → wpis ze zdjęciem → zapis/odczyt → cofnij', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date(`${OCZEKIWANE.dzis}T10:00:00`));
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytajPlik(page, `${NAZWA}.planer.json`, BEZ_PLANU);
  await expect(plan(page)).toBeVisible();

  // 1. Plan i „Zaplanuj od daty”: daty w pliku = ręczny .oczekiwane.json.
  await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
  await plan(page).getByLabel('Początek budowy').fill(OCZEKIWANE.start);
  await plan(page).getByRole('button', { name: 'Zaplanuj od daty' }).click();
  const zaplanowany = (await zapisz(page, false)).dane.construction;
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(zaplanowany?.start).toBe(OCZEKIWANE.start);
  for (const [id, [od, doDnia]] of Object.entries(OCZEKIWANE.zPustegoStanu.plan)) {
    if (id === OCZEKIWANE.pominiety) continue;
    const s = zaplanowany?.steps[id];
    expect([s?.planStart, s?.planEnd], id).toEqual([od, doDnia]);
  }

  // 2. Statusy: zrobiony krok i krok pominięty (nie blokuje zależnego „Projekt budowlany”).
  const ocena = await otworzKrok(page, 'dzialka-formalnosci', 'ocena-dzialki');
  await ocena.getByLabel('Status: Ocena działki').selectOption('done');
  await expect(ocena).toHaveAttribute('data-status', 'done');
  const badania = await otworzKrok(page, 'dzialka-formalnosci', OCZEKIWANE.pominiety);
  await badania.getByLabel('Status: Badania gruntu').selectOption('skipped');
  await expect(badania).toHaveAttribute('data-status', 'skipped');
  const budowlany = await otworzKrok(page, 'projekt', 'projekt-budowlany');
  const blokery = budowlany.getByTestId('blokery');
  await expect(blokery).toContainText('Czeka na krok: Projekt koncepcyjny');
  await expect(blokery).toContainText('Czeka na krok: Warunki przyłączenia mediów');
  await expect(blokery).not.toContainText('Badania gruntu');
  await expect(plan(page).getByTestId('na-dzis')).toContainText('Projekt budowlany');

  // 3. Oś czasu: pasek kroku ma daty planu.
  await plan(page).getByRole('button', { name: 'Pokaż oś czasu' }).click();
  const os = plan(page).getByTestId('os-czasu');
  await expect(os).toBeVisible();
  await os.getByRole('button', { name: 'Dzień', exact: true }).click();
  await os.getByTestId('wiersz-etapu').nth(1).click(); // etap „Projekt”
  const pasek = os.locator('[data-testid="pasek-planu"][data-id="projekt-budowlany"]');
  await expect(pasek).toHaveAttribute(
    'data-od',
    OCZEKIWANE.zPustegoStanu.plan['projekt-budowlany']?.[0] ?? '',
  );
  await expect(pasek).toHaveAttribute(
    'data-do',
    OCZEKIWANE.zPustegoStanu.plan['projekt-budowlany']?.[1] ?? '',
  );
  await expect(os.getByTestId('linia-dzis')).toHaveAttribute('data-dzien', OCZEKIWANE.dzis);

  // 4. 3D na dzień: osiem dni wzorca (suwak → hak sceny).
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as OknoZHakiem).__scena !== undefined);
  await expect(suwak(page)).toBeVisible();
  for (const d of OCZEKIWANE.zPustegoStanu.dni) {
    await suwak(page).fill(String(numerDnia(d.dzien)));
    await expect(suwak(page)).toHaveAttribute('data-dzien', d.dzien);
    await expect
      .poll(async () => {
        const w = await budowa(page);
        return w?.aktywna ? { etapId: w.etapId, czesci: w.czesci } : null;
      }, d.opis)
      .toEqual({ etapId: d.etapId, czesci: d.czesci });
  }

  // 5. Wpis ze zdjęciem (plik testowy) w notatniku.
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(notatnik(page)).toBeVisible();
  const formularz = notatnik(page).getByTestId('formularz-wpisu');
  await formularz
    .getByTestId('zdjecie-plik')
    .setInputFiles({ name: 'plac.png', mimeType: 'image/png', buffer: PNG });
  await expect(formularz.getByTestId('miniatura')).toBeVisible();
  await formularz.getByLabel('Treść wpisu').fill('Plac budowy ogrodzony');
  await formularz.getByRole('button', { name: 'Dodaj wpis' }).click();
  await expect(wpisy(page)).toHaveCount(1);
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();

  // 6. Zapis i odczyt bez zmian: plik → wczytanie → ten sam plik, tylko id zdjęcia (bez `data:`).
  const zapis = await zapisz(page);
  const wpis = zapis.dane.construction?.journal[0];
  expect(wpis?.text).toBe('Plac budowy ogrodzony');
  expect(wpis?.photos).toHaveLength(1);
  expect(wpis?.photos[0]).toMatch(/^zdj-/);
  expect(zapis.tekst).not.toContain('data:');
  await wczytajPlik(page, 'zapis.planer.json', zapis.tekst);
  await expect(wpisy(page)).toHaveCount(1);
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();
  expect((await zapisz(page)).dane).toEqual(zapis.dane);

  // 7. Cofnij: usunięcie wpisu i „Cofnij” przywraca wpis ze zdjęciem i identyczny plik.
  await wpisy(page)
    .first()
    .getByRole('button', { name: /^Usuń wpis/ })
    .click();
  await expect(wpisy(page)).toHaveCount(0);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(wpisy(page)).toHaveCount(1);
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();
  expect((await zapisz(page)).dane).toEqual(zapis.dane);
});

test('wzorzec z pełnym planem: statusy i „Na dziś” na 2027-09-15', async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${OCZEKIWANE.dzis}T10:00:00`));
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytajPlik(page, `${NAZWA}.planer.json`, JSON.stringify(WZORZEC));
  const naDzis = plan(page).getByTestId('na-dzis');
  await expect(naDzis).toBeVisible();
  // Kroki w trakcie, przypomnienie własne i start wkrótce — dokładnie jak w .oczekiwane.json.
  await expect(naDzis).toContainText('Warunki przyłączenia mediów');
  await expect(naDzis).toContainText('Wybór projektanta');
  await expect(naDzis).toContainText('Wybór kierownika budowy');
  await expect(naDzis).toContainText('Projekt budowlany');
  const pominiety = await otworzKrok(page, 'dzialka-formalnosci', OCZEKIWANE.pominiety);
  await expect(pominiety).toHaveAttribute('data-status', 'skipped');
  const zrobiony = await otworzKrok(page, 'dzialka-formalnosci', 'ocena-dzialki');
  await expect(zrobiony).toHaveAttribute('data-status', 'done');
  await expect(plan(page).getByTestId('wykonawcy')).toContainText('Pracownia projektowa');
  await expect(plan(page).getByTestId('wykonawcy')).toContainText('Biuro geodezyjne');
  await expect(notatnik(page).getByTestId('filtr-wpisow')).toBeVisible();
});

test('budżet: JS startowy ≤ 490 kB', async ({ browser }, testInfo) => {
  const kontekst = await browser.newContext(testInfo.project.use);
  const page = await kontekst.newPage();
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const js = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => /\.js(\?|$)/.test(e.name))
      .reduce((s, e) => s + (e as PerformanceResourceTiming).decodedBodySize, 0),
  );
  await kontekst.close();
  expect(js, `JS startowy: ${js} B`).toBeGreaterThan(0);
  expect(js, `JS startowy: ${js} B`).toBeLessThanOrEqual(490_000);
});
