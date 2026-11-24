import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { dataPl } from './dataPl';
import { klikNaglowka } from './naglowek';
import { tekstPdf } from './tekstPdf';

/*
 * E22-04c (ADR-051 p. 8) — protokoły prób i przypomnienia okresowe w interfejsie, na wzorcu
 * `protokoly-dom` (listy produkcyjne, zegar podstawiony). Protokół wpisuje osoba podpisująca;
 * aplikacja niczego nie ocenia. Przypomnienia = ręczne `protokoly-dom.oczekiwane.json`.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const PLIK = wzor('protokoly-dom.planer.json');
interface Przypomnienie {
  rodzaj: string;
  punktId: string;
  termin: string | null;
  dni: number | null;
}
const OCZEKIWANE = JSON.parse(wzor('protokoly-dom.oczekiwane.json')) as {
  zRegulami: Record<string, Przypomnienie[]>;
  bezRegul: Record<string, Przypomnienie[]>;
};
const FIKCYJNE = JSON.parse(wzor('protokoly-dom.reguly-fikcyjne.json')) as {
  zestawOkresow: unknown;
};
const NAZWY = Object.fromEntries(
  (
    JSON.parse(
      readFileSync(new URL('../../dane/budowa/listy/indeks.json', import.meta.url), 'utf8'),
    ) as { etapy: { id: string; nazwa: string }[] }
  ).etapy.map((e) => [e.id, e.nazwa]),
) as Record<string, string>;
const KLUCZ = 'planer-dzialki:funkcje';

interface Opcje {
  dzien?: string;
  pref?: unknown;
  fikcyjne?: boolean;
  plik?: string;
}

async function start(page: Page, o: Opcje = {}) {
  await page.clock.setFixedTime(new Date(`${o.dzien ?? '2027-06-19'}T10:00:00`));
  await page.addInitScript(
    ([pref, klucz, zestaw]) => {
      const w = window as unknown as Record<string, unknown>;
      if (zestaw !== null) w.__PLANER_ZESTAW_PROCEDUR__ = zestaw;
      if (pref !== null && localStorage.getItem(klucz as string) === null)
        localStorage.setItem(klucz as string, JSON.stringify(pref));
    },
    [o.pref ?? null, KLUCZ, o.fikcyjne === true ? FIKCYJNE.zestawOkresow : null] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'protokoly-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(o.plik ?? PLIK),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const plan = (page: Page) => page.getByTestId('plan-budowy');
const listy = (page: Page) => page.getByTestId('listy-kontrolne');
const punkt = (e: Locator, id: string) => e.locator(`[data-punkt="${id}"]`);

async function szczegoly(page: Page, etapId: string, id: string): Promise<Locator> {
  if (!(await listy(page).isVisible())) {
    await plan(page).getByRole('tab', { name: 'Listy kontrolne' }).click();
    await expect(listy(page)).toBeVisible();
  }
  const e = page.getByTestId(`etap-listy-${etapId}`);
  const przycisk = e.getByRole('button', { name: new RegExp(`^${NAZWY[etapId]}`) });
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  const p = punkt(e, id);
  await p.getByRole('button', { name: /^Termin, zdjęcie, notatka: / }).click();
  const s = p.getByTestId('szczegoly-punktu');
  await expect(s).toBeVisible();
  return s;
}

const wPliku = async (page: Page) => {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const okno = page.getByRole('alertdialog');
  await okno
    .getByRole('button', { name: 'Zapisz plik' })
    .click({ timeout: 3000 })
    .catch(() => undefined);
  return { tekst: readFileSync((await (await pobieranie).path()) ?? '', 'utf8'), okno };
};

const stanPliku = (tekst: string) =>
  (
    JSON.parse(tekst) as {
      checks: { state: Record<string, { protocols?: Record<string, unknown>[] }> };
    }
  ).checks.state;

async function dodajWode(page: Page): Promise<Locator> {
  const s = await szczegoly(page, 'instalacje', 'in-woda-proba');
  const grupa = s.getByRole('group', { name: 'Protokoły prób' });
  await expect(grupa.getByTestId('protokol')).toHaveCount(0);
  await grupa.getByRole('button', { name: 'Dodaj protokół' }).click();
  const f = grupa.getByRole('form', { name: 'Nowy protokół' });
  await f.getByLabel(/^Ciśnienie próby/).fill('900');
  await f.getByLabel(/^Czas trwania próby/).fill('30');
  await f.getByLabel(/^Spadek ciśnienia/).fill('0');
  await f.getByLabel(/^Brak widocznych przecieków/).selectOption('1');
  await f.getByLabel('Wynik wpisany przez osobę podpisującą').selectOption('pass');
  await f.getByLabel('Podpisujący (imię i nazwisko)').fill('Jan Testowy');
  await f.getByRole('button', { name: 'Zapisz protokół' }).click();
  return grupa;
}

test('jedno zatwierdzenie protokołu = jedno „Cofnij”', async ({ page }) => {
  await start(page, { plik: bezProtokolu('in-woda-proba') });
  const grupa = await dodajWode(page);
  await expect(grupa.getByTestId('protokol')).toHaveCount(1);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(grupa.getByTestId('protokol')).toHaveCount(0);
});

test('dodanie protokołu: wartości całkowite, przeładowanie, plik', async ({ page }) => {
  await start(page, { plik: bezProtokolu('in-woda-proba') });
  const grupa = await dodajWode(page);
  const wpis = grupa.getByTestId('protokol');
  await expect(wpis).toHaveCount(1);
  await expect(wpis).toContainText('wynik: pozytywny');
  await expect(wpis).toContainText('900 kPa');
  await expect(wpis).toContainText('Podpisujący: Jan Testowy');

  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const s2 = await szczegoly(page, 'instalacje', 'in-woda-proba');
  await expect(s2.getByTestId('protokol')).toHaveCount(1);

  const { tekst } = await wPliku(page);
  const pr = stanPliku(tekst)['in-woda-proba']?.protocols ?? [];
  expect(pr).toHaveLength(1);
  expect(pr[0]).toMatchObject({
    kind: 'woda',
    result: 'pass',
    signedBy: 'Jan Testowy',
    values: {
      'cisnienie-proby': 900,
      'czas-proby': 30,
      'spadek-cisnienia': 0,
      'brak-przeciekow': 1,
    },
  });
  for (const v of Object.values(pr[0]?.values as Record<string, unknown>))
    expect(Number.isInteger(v)).toBe(true);
});

test('wartość ułamkowa i brak wyniku: komunikat przy polu, bez operacji', async ({ page }) => {
  await start(page, { plik: bezProtokolu('in-woda-proba') });
  const s = await szczegoly(page, 'instalacje', 'in-woda-proba');
  const grupa = s.getByRole('group', { name: 'Protokoły prób' });
  await grupa.getByRole('button', { name: 'Dodaj protokół' }).click();
  const f = grupa.getByRole('form', { name: 'Nowy protokół' });
  const cofnij = page.getByRole('button', { name: /^Cofnij/ });
  const przed = await cofnij.isEnabled();
  await f.getByLabel(/^Ciśnienie próby/).fill('9,5');
  await f.getByLabel('Wynik wpisany przez osobę podpisującą').selectOption('pass');
  await f.getByRole('button', { name: 'Zapisz protokół' }).click();
  const pole = f.getByLabel(/^Ciśnienie próby/);
  await expect(pole).toHaveAttribute('aria-invalid', 'true');
  await expect(f.getByRole('alert').filter({ hasText: 'liczbę całkowitą' })).toBeVisible();
  await expect(grupa.getByTestId('protokol')).toHaveCount(0);
  await expect(cofnij.isEnabled()).resolves.toBe(przed);
  await pole.fill('900');
  await f.getByLabel('Wynik wpisany przez osobę podpisującą').selectOption('');
  await f.getByRole('button', { name: 'Zapisz protokół' }).click();
  await expect(f.getByRole('alert').filter({ hasText: 'Wybierz wynik' })).toBeVisible();
  await expect(grupa.getByTestId('protokol')).toHaveCount(0);
});

test('PDF protokołu: ostrzeżenie RODO z podpisującym, %PDF-, tekst z wartościami', async ({
  page,
}) => {
  await start(page);
  const s = await szczegoly(page, 'instalacje', 'in-woda-proba');
  const wpis = s.getByTestId('protokol');
  await expect(wpis).toHaveCount(1);
  await wpis.getByRole('button', { name: /^Pobierz PDF protokołu/ }).click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('Jan Testowy');
  await expect(okno).toContainText('RODO');
  const pobranie = page.waitForEvent('download');
  await okno.getByRole('button', { name: 'Pobierz PDF' }).click();
  const d = await pobranie;
  expect(d.suggestedFilename()).toBe('protokol-woda-2027-06-10.pdf');
  const b = readFileSync((await d.path()) ?? '');
  expect(b.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  const tekst = (await tekstPdf(b)).replace(/\s+/g, '');
  expect(tekst).toContain('900');
  expect(tekst).toContain('kPa');
  expect(tekst).toContain('Jan Testowy'.replace(/\s+/g, ''));
});

test('punkt bez okresu w danych: formularz przypominania zwinięty pod „Przypominaj okresowo…”', async ({
  page,
}) => {
  await start(page);
  const s = await szczegoly(page, 'instalacje', 'in-woda-proba');
  const g = s.getByRole('group', { name: 'Przypomnienia punktu' });
  await expect(g.getByLabel('Powtarzaj co … miesięcy')).toBeHidden();
  await g.getByText('Przypominaj okresowo…').click();
  await expect(g.getByLabel('Powtarzaj co … miesięcy')).toBeVisible();
});

test('powtarzanie i okres z punktu: zapis, jedno „Cofnij”, plakietka bez okresu w przepisach', async ({
  page,
}) => {
  await start(page);
  const s = await szczegoly(page, 'po-budowie', 'pb-przeglad-roczny-budynku');
  const g = s.getByRole('group', { name: 'Przypomnienia punktu' });
  // E22-14f2: formularz jest od razu rozwinięty tylko przy punkcie z `okres` w danych (przegląd roczny).
  await expect(g.locator('details')).toHaveAttribute('open', '');
  await g.getByLabel('Powtarzaj co … miesięcy').fill('0');
  await g.getByRole('button', { name: 'Zapisz powtarzanie' }).click();
  await expect(g.getByRole('alert')).toContainText('od 1 do 120');
  await g.getByLabel('Powtarzaj co … miesięcy').fill('12');
  await g.getByLabel('Powtarzaj od dnia').fill('2027-09-15');
  await g.getByRole('button', { name: 'Zapisz powtarzanie' }).click();
  await expect(g.getByRole('button', { name: 'Wyłącz powtarzanie' })).toBeVisible();
  await expect(g.getByText('okres z przepisów — do potwierdzenia')).toBeVisible();
  await g.getByLabel('Okres z umowy (miesięcy, puste = z przepisów)').fill('24');
  await g.getByRole('button', { name: 'Zapisz okres' }).click();
  await expect(g.getByText('okres z przepisów — do potwierdzenia')).toHaveCount(0);
  const { tekst } = await wPliku(page);
  const st = JSON.parse(tekst) as {
    checks: { state: Record<string, { repeat?: unknown; period?: unknown }> };
  };
  expect(st.checks.state['pb-przeglad-roczny-budynku']?.repeat).toEqual({
    from: '2027-09-15',
    everyMonths: 12,
  });
  expect(st.checks.state['pb-przeglad-roczny-budynku']?.period).toMatchObject({ months: 24 });
});

for (const [nazwa, fikcyjne, klucz] of [
  ['z regułami fikcyjnymi', true, 'zRegulami'],
  ['bez reguł (produkcyjne puste)', false, 'bezRegul'],
] as const) {
  for (const dzien of ['2027-09-15', '2028-01-30', '2028-02-28']) {
    test(`przypomnienia okresowe ${nazwa}, ${dzien}: jak w oczekiwanym`, async ({ page }) => {
      await start(page, { dzien, fikcyjne });
      await plan(page).waitFor();
      const oczekiwane = OCZEKIWANE[klucz][dzien] ?? [];
      const sekcja = plan(page).getByTestId('przypomnienia-okresowe');
      if (oczekiwane.length === 0) {
        await expect(sekcja).toHaveCount(0);
        return;
      }
      const wiersze = sekcja.getByTestId('przypomnienie-okresowe');
      await expect(wiersze).toHaveCount(oczekiwane.length);
      for (const [i, p] of oczekiwane.entries()) {
        if (p.termin === null)
          await expect(wiersze.nth(i)).toContainText('sprawdź okres w umowie / u prawnika');
        else await expect(wiersze.nth(i)).toContainText(dataPl(p.termin));
      }
    });
  }
}

test('„Co teraz”: zaległe okresy z przypomnień', async ({ page }) => {
  await start(page, { dzien: '2028-01-30', fikcyjne: true });
  const karta = page.getByTestId('karta-co-teraz');
  // E22-14f2: po E22-14a „Co teraz” pokazuje tylko zaległe (okres minął albo termin cykliczny dziś/wcześniej);
  // `powtorzenie` za 1 dzień (in-co-proba, 2028-01-31) jest w panelu planu, nie na karcie — liczba z pliku wzorcowego.
  const zalegle = (OCZEKIWANE.zRegulami['2028-01-30'] ?? []).filter(
    (p) => p.rodzaj === 'okres-minal' || (p.rodzaj === 'powtorzenie' && (p.dni ?? 1) <= 0),
  );
  expect(zalegle).toHaveLength(1);
  await expect(karta.getByTestId('przypomnienie-okresowe')).toHaveCount(zalegle.length);
  await expect(karta).toContainText('okres minął');
});

test('wyłączone „protokoły”: brak przycisków i przypomnień, plik bajt w bajt, dane wracają po włączeniu', async ({
  page,
}) => {
  await start(page, { dzien: '2028-01-30', pref: { v: 1, wyl: ['protokoly'] } });
  const s = await szczegoly(page, 'instalacje', 'in-woda-proba');
  await expect(s.getByRole('button', { name: 'Dodaj protokół' })).toHaveCount(0);
  await expect(s.getByRole('group', { name: 'Przypomnienia punktu' })).toHaveCount(0);
  await expect(page.getByTestId('przypomnienie-okresowe')).toHaveCount(0);
  const { tekst } = await wPliku(page);
  const stan = (JSON.parse(tekst) as { checks: unknown }).checks;
  expect(stan).toEqual((JSON.parse(PLIK) as { checks: unknown }).checks);
  expect(stanPliku(tekst)['in-woda-proba']?.protocols).toHaveLength(1);

  await page.evaluate((k) => localStorage.removeItem(k), KLUCZ);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

/** Plik wzorca bez protokołów jednego punktu (do testów dodawania). */
function bezProtokolu(id: string): string {
  const p = JSON.parse(PLIK) as { checks: { state: Record<string, Record<string, unknown>> } };
  const { [id]: stan, ...reszta } = p.checks.state;
  const { protocols: _p, ...bez } = stan ?? {};
  p.checks.state = Object.keys(bez).length === 0 ? reszta : { ...reszta, [id]: bez };
  return JSON.stringify(p);
}
