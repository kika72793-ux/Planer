import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E21-05b (ADR-049) — szczegóły punktu listy: notatka, data, kto, zdjęcia, ceny i zdjęcie przed
 * zakryciem. Wzorzec `listy-dom` (+ `listy-dom.ceny-koszty.json` jako `costs`, cennik fikcyjny
 * podstawiony w trybie e2e); ceny punktów porównujemy z ręcznym `listy-dom.ceny-oczekiwane.json`.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const dane = (n: string) =>
  readFileSync(new URL(`../../dane/budowa/listy/${n}`, import.meta.url), 'utf8');
const PLIK = wzor('listy-dom.planer.json');
const PLIK_Z_KOSZTAMI = JSON.stringify({
  ...(JSON.parse(PLIK) as object),
  costs: JSON.parse(wzor('listy-dom.ceny-koszty.json')) as unknown,
});
const CENY = JSON.parse(wzor('listy-dom.ceny-oczekiwane.json')) as {
  pozycjeCennika: Record<string, string[]>;
  ceny: Record<string, { planGr: number | null; wydatkiGr: number; podwojne: boolean }>;
};
const FIKCYJNE = JSON.parse(wzor('listy-fikcyjne.json')) as { punkty: { id: string }[] }[];
const STAN_ZERO = JSON.parse(dane('stan-zero.json')) as { punkty: { id: string; tytul: string }[] };
const NAZWY = Object.fromEntries(
  (JSON.parse(dane('indeks.json')) as { etapy: { id: string; nazwa: string }[] }).etapy.map((e) => [
    e.id,
    e.nazwa,
  ]),
) as Record<string, string>;
const tytul = (id: string) => STAN_ZERO.punkty.find((p) => p.id === id)?.tytul ?? id;
const KLUCZ = 'planer-dzialki:funkcje';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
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

/** Listy bez `pozycjeCennika` z danych — tylko z pliku oczekiwanego (jak w teście jednostkowym). */
const zPozycjami = (listy: unknown[]) =>
  (listy as { punkty: { id: string; pozycjeCennika?: string[] }[] }[]).map((l) => ({
    ...l,
    punkty: l.punkty.map(({ pozycjeCennika: _, ...p }) =>
      CENY.pozycjeCennika[p.id] === undefined
        ? p
        : { ...p, pozycjeCennika: CENY.pozycjeCennika[p.id] },
    ),
  }));
const LISTY = zPozycjami([...FIKCYJNE, STAN_ZERO]);

interface Opcje {
  pref?: unknown;
  koszty?: boolean;
  listy?: unknown[];
  /** Dodatkowy stan punktów w pliku (np. zdjęcie z innego urządzenia). */
  stan?: Record<string, unknown>;
}

function plik(o: Opcje): string {
  const p = JSON.parse(o.koszty ? PLIK_Z_KOSZTAMI : PLIK) as {
    checks: { state: Record<string, unknown> };
  };
  Object.assign(p.checks.state, JSON.parse(JSON.stringify(o.stan ?? {})));
  return JSON.stringify(p);
}

async function start(page: Page, o: Opcje = {}) {
  await page.clock.setFixedTime(new Date('2027-06-19T10:00:00'));
  await page.addInitScript(
    ([listy, pref, klucz, kosztorys]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_LISTY__ = { listy };
      w.__PLANER_KOSZTORYS__ = kosztorys;
      if (pref !== null && localStorage.getItem(klucz as string) === null)
        localStorage.setItem(klucz as string, JSON.stringify(pref));
    },
    [
      o.listy ?? LISTY,
      o.pref ?? null,
      KLUCZ,
      {
        cennik: JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json')),
        zalozenia: ZALOZENIA,
        warianty: JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json')),
      },
    ] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'listy-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(plik(o)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const plan = (page: Page) => page.getByTestId('plan-budowy');
const listy = (page: Page) => page.getByTestId('listy-kontrolne');
const etap = (page: Page, id: string) => page.getByTestId(`etap-listy-${id}`);
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ }).click();

async function otworzEtap(page: Page, id: string): Promise<Locator> {
  if (!(await listy(page).isVisible())) {
    await plan(page).getByRole('tab', { name: 'Listy kontrolne' }).click();
    await expect(listy(page)).toBeVisible();
  }
  const przycisk = etap(page, id).getByRole('button', { name: new RegExp(`^${NAZWY[id]}`) });
  await expect(przycisk).toBeVisible();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  return etap(page, id);
}

const punkt = (e: Locator, id: string) => e.locator(`[data-punkt="${id}"]`);
async function szczegoly(e: Locator, id: string): Promise<Locator> {
  const p = punkt(e, id);
  await p.getByRole('button', { name: /^Termin, zdjęcie, notatka: / }).click();
  const s = p.getByTestId('szczegoly-punktu');
  await expect(s).toBeVisible();
  return s;
}

interface PlikProjektu {
  checks: { state: Record<string, { photos?: string[] } & Record<string, unknown>> };
  costs: {
    expenses: ({ checkItemId?: string; photos: string[] } & Record<string, unknown>)[];
  };
}

async function zapiszPlik(page: Page) {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const okno = page.getByRole('alertdialog');
  // Notatki i „kto” w listach to dane osobowe — najpierw potwierdzenie RODO.
  await okno
    .getByRole('button', { name: 'Zapisz plik' })
    .click({ timeout: 3000 })
    .catch(() => undefined);
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return { tekst, dane: JSON.parse(tekst) as PlikProjektu };
}

test('zdjęcie przy punkcie: miniatura, przeładowanie, w pliku tylko id', async ({ page }) => {
  await start(page);
  const e = await otworzEtap(page, 'stan-zero');
  const s = await szczegoly(e, 'sz-wloty-zabezpieczone');
  await s
    .getByTestId('zdjecie-punktu-plik')
    .setInputFiles({ name: 'wlot.png', mimeType: 'image/png', buffer: PNG });
  await expect(s.getByTestId('miniatura')).toBeVisible();
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');

  const { tekst, dane: plik } = await zapiszPlik(page);
  const zdjecia = plik.checks.state['sz-wloty-zabezpieczone']?.photos ?? [];
  expect(zdjecia).toHaveLength(1);
  expect(zdjecia[0]).toMatch(/^zdj-/);
  expect(tekst).not.toContain('data:image');
  expect(tekst).not.toContain('iVBORw0KGgo');

  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const e2 = await otworzEtap(page, 'stan-zero');
  const s2 = await szczegoly(e2, 'sz-wloty-zabezpieczone');
  await expect(s2.getByTestId('miniatura')).toBeVisible();
  await expect(s2.getByTestId('zdjecie-brak')).toHaveCount(0);
});

test('zdjęcie z innego urządzenia (id w pliku, brak w magazynie): zastępnik zamiast miniatury', async ({
  page,
}) => {
  await start(page, {
    stan: { 'sz-wloty-zabezpieczone': { photos: ['zdj-zzzzzzzzzzzz'], coveredPhotos: undefined } },
  });
  const e = await otworzEtap(page, 'stan-zero');
  const s = await szczegoly(e, 'sz-wloty-zabezpieczone');
  await expect(s.getByTestId('zdjecie-brak')).toHaveText('Zdjęcie jest na innym urządzeniu');
  await expect(s.getByTestId('miniatura')).toHaveCount(0);
});

test('termin, kto, „to moje” i notatka: jedna operacja każde, jedno „Cofnij” przywraca', async ({
  page,
}) => {
  await start(page);
  const e = await otworzEtap(page, 'stan-zero');
  const p = punkt(e, 'sz-wloty-zabezpieczone');
  const s = await szczegoly(e, 'sz-wloty-zabezpieczone');
  await s.getByLabel('Termin', { exact: true }).fill('2027-07-15');
  await expect(p.getByTestId('skrot-stanu')).toContainText('Termin: 2027-07-15');
  await s.getByLabel('Kto', { exact: true }).fill('Ja');
  await s.getByLabel('Kto', { exact: true }).blur();
  await expect(p.getByTestId('skrot-stanu')).toContainText('Kto: Ja');
  await s.getByLabel('Notatka', { exact: true }).fill('Zabezpieczone folią.');
  await s.getByRole('button', { name: 'Zapisz notatkę' }).click();
  await expect(p.getByTestId('skrot-stanu')).toContainText('Notatka: Zabezpieczone folią.');
  await s.getByRole('checkbox', { name: 'To moje' }).check();
  const filtr = listy(page).getByRole('group', { name: 'Filtr punktów' });
  await filtr.getByRole('button', { name: 'Moje' }).click();
  await expect(punkt(e, 'sz-wloty-zabezpieczone')).toBeVisible();
  await filtr.getByRole('button', { name: 'Wszystkie' }).click();

  await cofnij(page); // „to moje”
  await cofnij(page); // notatka
  await expect(p.getByTestId('skrot-stanu')).not.toContainText('Notatka');
  await cofnij(page); // kto
  await cofnij(page); // termin
  await expect(p.getByTestId('skrot-stanu')).toHaveCount(0);
});

test('odhaczenie zapisuje datę (dziś), data zrobienia jest edytowalna', async ({ page }) => {
  await start(page);
  const e = await otworzEtap(page, 'stan-zero');
  await e.getByRole('checkbox', { name: tytul('sz-wloty-zabezpieczone'), exact: true }).check();
  const s = await szczegoly(e, 'sz-wloty-zabezpieczone');
  await expect(s.getByLabel('Data zrobienia')).toHaveValue('2027-06-19');
  await s.getByLabel('Data zrobienia').fill('2027-06-10');
  await expect(s.getByLabel('Data zrobienia')).toHaveValue('2027-06-10');
  await cofnij(page);
  await expect(s.getByLabel('Data zrobienia')).toHaveValue('2027-06-19');
});

test('plakietki: „do potwierdzenia” i „sprawdź, czy program trwa” po wazneDo', async ({ page }) => {
  const listy2 = zPozycjami(
    FIKCYJNE.map((l) => ({
      ...l,
      punkty: l.punkty.map((p) =>
        p.id === 't-fin-rezerwa'
          ? { ...p, doPotwierdzenia: 'Źródła podają różne kwoty.', wazneDo: '2027-01-31' }
          : p,
      ),
    })),
  );
  await start(page, { listy: listy2 });
  const e = await otworzEtap(page, 'finanse');
  const p = punkt(e, 't-fin-rezerwa');
  // Pełny poziom: krótka plakietka, pełny tekst po rozwinięciu (E21-08e).
  await expect(p).not.toContainText('Źródła podają różne kwoty.');
  await p.getByRole('button', { name: /^Sprawdź u doradcy/ }).click();
  await expect(p.getByTestId('do-potwierdzenia')).toHaveText(
    'Do potwierdzenia: Źródła podają różne kwoty.',
  );
  await expect(p).toContainText('sprawdź, czy program trwa (ważne do 2027-01-31)');
  await expect(punkt(e, 't-fin-budzet')).not.toContainText('sprawdź, czy program trwa');
});

test('zz: odbiór przed zakryciem bez zdjęcia nie daje się odhaczyć, po zdjęciu — tak', async ({
  page,
}) => {
  await start(page, { pref: { v: 1, zz: true } });
  const e = await otworzEtap(page, 'stan-zero');
  const kratka = e.getByRole('checkbox', { name: tytul('sz-zbrojenie-otulina'), exact: true });
  await expect(kratka).toBeDisabled();
  // Pole zostaje fokusowalne (aria-disabled), ale Spacja go nie odhacza.
  await kratka.focus();
  await page.keyboard.press('Space');
  await expect(kratka).not.toBeChecked();
  await expect(punkt(e, 'sz-zbrojenie-otulina').getByTestId('blokada-zz')).toContainText(
    'zdjęcie przed zakryciem',
  );
  await expect(kratka).toHaveAccessibleDescription(/zdjęcie przed zakryciem/);
  const s = await szczegoly(e, 'sz-zbrojenie-otulina');
  await expect(s.getByText('Zrób zdjęcie, zanim zostanie zasypane lub zakryte.')).toBeVisible();
  await s
    .getByTestId('zdjecie-przed-zakryciem-plik')
    .setInputFiles({ name: 'otulina.png', mimeType: 'image/png', buffer: PNG });
  await expect(kratka).toBeEnabled();
  await kratka.check();
  await expect(kratka).toBeChecked();
  await s.getByRole('checkbox', { name: 'Wpis w dzienniku budowy dokonany' }).check();
  await cofnij(page);
  await cofnij(page);
  await cofnij(page); // zdjęcie przed zakryciem znika — kratka znów zablokowana
  await expect(kratka).toBeDisabled();
});

test('zz: plik z odbiorem odhaczonym bez zdjęcia wczytuje się bez błędu i da się odznaczyć', async ({
  page,
}) => {
  await start(page, { pref: { v: 1, zz: true } });
  const e = await otworzEtap(page, 'stan-zero');
  const kratka = e.getByRole('checkbox', { name: tytul('sz-podloze-gruntowe'), exact: true });
  await expect(kratka).toBeChecked();
  await expect(kratka).toBeEnabled();
  await kratka.uncheck();
  await expect(kratka).toBeDisabled();
});

test('bez zz (domyślnie) odbiór przed zakryciem odhacza się bez zdjęcia', async ({ page }) => {
  await start(page);
  const e = await otworzEtap(page, 'stan-zero');
  const kratka = e.getByRole('checkbox', { name: tytul('sz-zbrojenie-otulina'), exact: true });
  await kratka.check();
  await expect(kratka).toBeChecked();
});

test('ceny: cena planowana i wydatki punktów = ręczny plik oczekiwany; ostrzeżenie o podwójnym liczeniu', async ({
  page,
}) => {
  await start(page, { koszty: true });
  for (const [etapId, id] of [
    ['stan-zero', 'sz-szalunki'],
    ['stan-zero', 'sz-zbrojenie-uklad'],
    ['stan-zero', 'moj-wykop001'],
    ['projekt', 't-pr-projektant'],
  ] as const) {
    const e = await otworzEtap(page, etapId);
    const s = await szczegoly(e, id);
    const oczekiwana = CENY.ceny[id];
    if (!oczekiwana) throw new Error(`brak ${id}`);
    await expect(s.getByTestId('cena-planowana')).toHaveAttribute(
      'data-gr',
      String(oczekiwana.planGr ?? ''),
    );
    await expect(s.getByTestId('cena-wydatki')).toHaveAttribute(
      'data-gr',
      String(oczekiwana.wydatkiGr),
    );
    await expect(s.getByTestId('ostrzezenie-podwojne')).toHaveCount(oczekiwana.podwojne ? 1 : 0);
  }
});

test('„Dodaj cenę planowaną” przy punkcie z modelem ostrzega o podwójnym liczeniu; jedno „Cofnij”', async ({
  page,
}) => {
  await start(page, { koszty: true });
  const e = await otworzEtap(page, 'stan-zero');
  const s = await szczegoly(e, 'sz-szalunki');
  const przed = Number(await s.getByTestId('cena-planowana').getAttribute('data-gr'));
  await s.getByRole('button', { name: 'Dodaj cenę planowaną' }).click();
  const f = s.getByRole('form', { name: 'Nowa cena planowana punktu' });
  await expect(f).toContainText('cenę z modelu');
  await f.getByLabel('Cena planowana (zł)').fill('100,00');
  await f.getByLabel('Kwota brutto czy netto').selectOption('brutto');
  await f.getByRole('button', { name: 'Zapisz cenę planowaną' }).click();
  await expect(s.getByTestId('cena-planowana')).toHaveAttribute('data-gr', String(przed + 10000));
  await expect(s.getByTestId('ostrzezenie-podwojne')).toBeVisible();
  await cofnij(page);
  await expect(s.getByTestId('cena-planowana')).toHaveAttribute('data-gr', String(przed));
});

test('„Dodaj wydatek” w punkcie bez kosztorysu tworzy kosztorys i wydatek; jedno „Cofnij” cofa oba', async ({
  page,
}) => {
  await start(page);
  const e = await otworzEtap(page, 'stan-zero');
  const s = await szczegoly(e, 'sz-wloty-zabezpieczone');
  await expect(page.getByTestId('budzet-wydatki')).toHaveCount(0);
  await s.getByRole('button', { name: 'Dodaj wydatek' }).click();
  const f = s.getByRole('form', { name: 'Nowy wydatek punktu' });
  await expect(f.getByLabel('Opis wydatku')).toHaveValue(
    tytul('sz-wloty-zabezpieczone').slice(0, 120),
  );
  await f.getByLabel('Opis wydatku').fill('Folia i taśma');
  await f.getByLabel('Kwota wydatku (zł)').fill('123,45');
  await f
    .getByTestId('skan-paragonu-plik')
    .setInputFiles({ name: 'paragon.png', mimeType: 'image/png', buffer: PNG });
  await expect(f.getByTestId('miniatura')).toBeVisible();
  await f.getByRole('button', { name: 'Zapisz wydatek' }).click();
  await expect(s.getByTestId('cena-wydatki')).toHaveAttribute('data-gr', '12345');
  await expect(s.getByTestId('wydatek-punktu')).toContainText('Folia i taśma');

  // Suma etapu w panelu „Kosztorys” = kwota wydatku.
  const wiersz = page
    .getByTestId('budzet-wydatki')
    .locator('[data-testid="wiersz-budzetu"][data-etap="stan-zero"]');
  await expect(wiersz.locator('td[data-gr]').nth(1)).toHaveAttribute('data-gr', '12345');

  const { dane: plik } = await zapiszPlik(page);
  const wydatek = plik.costs.expenses[0];
  if (!wydatek) throw new Error('brak wydatku');
  expect(wydatek).toMatchObject({
    stageId: 'stan-zero',
    checkItemId: 'sz-wloty-zabezpieczone',
    amount: 12345,
    kind: 'expense',
  });
  expect(wydatek.photos).toHaveLength(1);

  await cofnij(page); // jedna operacja: kosztorys i wydatek
  await expect(page.getByTestId('budzet-wydatki')).toHaveCount(0);
  await expect(s.getByTestId('cena-wydatki')).toHaveAttribute('data-gr', '0');
  await expect(page.getByRole('button', { name: 'Utwórz kosztorys' })).toBeVisible();
});

test('wyłączony „kosztorys”: brak sekcji cen, dane (wydatki) zostają w pliku', async ({ page }) => {
  await start(page, { koszty: true, pref: { v: 1, wyl: ['kosztorys'] } });
  const e = await otworzEtap(page, 'stan-zero');
  const s = await szczegoly(e, 'sz-szalunki');
  await expect(s.getByLabel('Notatka', { exact: true })).toBeVisible();
  await expect(s.getByTestId('ceny-punktu')).toHaveCount(0);
  await expect(s.getByRole('button', { name: 'Dodaj wydatek' })).toHaveCount(0);
  const { dane: plik } = await zapiszPlik(page);
  expect(plik.costs.expenses.filter((x) => x.checkItemId)).toHaveLength(6);
});

test('usunięcie punktu własnego z wydatkiem + „Cofnij” przywraca powiązanie', async ({ page }) => {
  await start(page, { koszty: true });
  const e = await otworzEtap(page, 'stan-zero');
  const s = await szczegoly(e, 'moj-wykop001');
  await expect(s.getByTestId('cena-wydatki')).toHaveAttribute('data-gr', '123457');
  await e.getByRole('button', { name: 'Usuń punkt: Zrobić zdjęcia dna wykopu' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Usuń punkt' }).click();
  await expect(punkt(e, 'moj-wykop001')).toHaveCount(0);
  await cofnij(page);
  await expect(punkt(e, 'moj-wykop001')).toBeVisible();
  const s2 = await szczegoly(e, 'moj-wykop001');
  await expect(s2.getByTestId('cena-wydatki')).toHaveAttribute('data-gr', '123457');
  await expect(s2.getByTestId('wydatek-punktu')).toHaveCount(1);
});

test('usterki: punkt własny „Usterka” z terminem i wykonawcą, filtr „Usterki otwarte”', async ({
  page,
}) => {
  await start(page);
  const e0 = await otworzEtap(page, 'stan-zero');
  await expect(e0).toBeVisible();
  await listy(page).getByRole('button', { name: 'Dodaj punkt własny' }).click();
  const f = listy(page).getByRole('form', { name: 'Nowy punkt własny' });
  await f.getByLabel('Tytuł punktu').fill('Rysa na tynku w salonie');
  await f.getByLabel('Etap punktu').selectOption('stan-zero');
  await f.getByLabel('Rodzaj punktu').selectOption('defect');
  await f.getByRole('button', { name: 'Dodaj punkt' }).click();
  const e = etap(page, 'stan-zero');
  const filtr = listy(page).getByRole('group', { name: 'Filtr punktów' });
  await filtr.getByRole('button', { name: 'Usterki otwarte' }).click();
  await expect(e.getByTestId('punkt-listy')).toHaveCount(1);
  const wiersz = e.getByTestId('punkt-listy').first();
  await wiersz.getByRole('button', { name: /^Termin, zdjęcie, notatka: / }).click();
  const s = wiersz.getByTestId('szczegoly-punktu');
  await s.getByLabel('Termin naprawy').fill('2027-08-01');
  await s.getByLabel('Wykonawca').fill('Ekipa tynkarska');
  await s.getByLabel('Wykonawca').blur();
  await expect(wiersz.getByTestId('skrot-stanu')).toContainText('Termin: 2027-08-01');
  await wiersz.getByRole('checkbox', { name: 'Rysa na tynku w salonie', exact: true }).click();
  await expect(e.getByTestId('punkt-listy')).toHaveCount(0);
  await filtr.getByRole('button', { name: 'Wszystkie' }).click();
  await expect(
    e.getByRole('checkbox', { name: 'Rysa na tynku w salonie', exact: true }),
  ).toBeChecked();
});

test('odhaczenie z notatką: najwyżej 3 dotknięcia od otwarcia etapu', async ({ page }) => {
  await start(page);
  const e = await otworzEtap(page, 'stan-zero');
  const p = punkt(e, 'sz-wloty-zabezpieczone');
  // Dotknięcie 1: kratka.
  await p.getByRole('checkbox', { name: tytul('sz-wloty-zabezpieczone'), exact: true }).click();
  // Dotknięcie 2: „Notatka” (szczegóły otwierają się z fokusem w polu).
  await p.getByRole('button', { name: /^Notatka: / }).click();
  const pole = p.getByLabel('Notatka', { exact: true });
  await expect(pole).toBeFocused();
  await page.keyboard.type('Wloty zasłonięte deską.');
  // Dotknięcie 3: „Zapisz notatkę”.
  await p.getByRole('button', { name: 'Zapisz notatkę' }).click();
  await expect(p.getByTestId('skrot-stanu')).toContainText('Notatka: Wloty zasłonięte deską.');
  await expect(
    p.getByRole('checkbox', { name: tytul('sz-wloty-zabezpieczone'), exact: true }),
  ).toBeChecked();
  const { dane: plik } = await zapiszPlik(page);
  expect(plik.checks.state['sz-wloty-zabezpieczone']).toMatchObject({
    status: 'done',
    on: '2027-06-19',
    notes: 'Wloty zasłonięte deską.',
  });
});

test('klawiatura i role: „Szczegóły” z klawiatury, pola z etykietami, ekspert: n otwiera notatkę', async ({
  page,
}, info) => {
  await start(page, {
    pref: { v: 1, z: 'ekspert', wyl: ['asystent', 'podpowiedzi'], p: 'ekspert', zz: false },
  });
  const e = await otworzEtap(page, 'stan-zero');
  const p = punkt(e, 'sz-wloty-zabezpieczone');
  const przycisk = p.getByRole('button', { name: /^Termin, zdjęcie, notatka: / });
  await przycisk.focus();
  await page.keyboard.press('Enter');
  await expect(przycisk).toHaveAttribute('aria-expanded', 'true');
  const s = p.getByTestId('szczegoly-punktu');
  for (const nazwa of ['Termin', 'Kto', 'Notatka']) {
    await expect(s.getByLabel(nazwa, { exact: true })).toBeVisible();
  }
  await expect(s.getByRole('checkbox', { name: 'To moje' })).toBeVisible();
  await expect(s.getByRole('group', { name: /^Zdjęcia punktu/ })).toBeVisible();
  await przycisk.press('Enter');
  await expect(s).toHaveCount(0);

  // Ekspert: `n` przy fokusie na kratce otwiera szczegóły z fokusem w notatce.
  await p.getByRole('checkbox', { name: tytul('sz-wloty-zabezpieczone'), exact: true }).focus();
  await page.keyboard.press('n');
  await expect(p.getByLabel('Notatka', { exact: true })).toBeFocused();
  await page.keyboard.type('n');
  await expect(p.getByLabel('Notatka', { exact: true })).toHaveValue('n');

  if (info.project.name === 'telefon') {
    for (const cel of [
      przycisk,
      p.getByRole('button', { name: /^Notatka: / }),
      s.getByRole('button', { name: 'Zapisz notatkę' }),
      s.getByRole('button', { name: /^Zrób zdjęcie/ }).first(),
    ]) {
      const ramka = await cel.boundingBox();
      expect(ramka?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    }
  }
});

test('axe: otwarte szczegóły punktu z cenami i formularzem wydatku bez poważnych naruszeń', async ({
  page,
}) => {
  await start(page, { koszty: true });
  const e = await otworzEtap(page, 'stan-zero');
  const s = await szczegoly(e, 'sz-zbrojenie-otulina');
  await expect(s.getByTestId('cena-planowana')).toBeVisible();
  await s.getByRole('button', { name: 'Dodaj wydatek' }).click();
  await expect(s.getByRole('form', { name: 'Nowy wydatek punktu' })).toBeVisible();
  const wynik = await new AxeBuilder({ page })
    .include('[data-testid="listy-kontrolne"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const ciezkie = wynik.violations
    .filter((n) => n.impact === 'serious' || n.impact === 'critical')
    .map((n) => `${n.id}: ${n.nodes.map((x) => x.target.join(' ')).join(' | ')}`);
  expect(ciezkie).toEqual([]);
});
