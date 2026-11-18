import { readFileSync } from 'node:fs';
import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { klikNaglowka } from './naglowek';

/*
 * E17-06 — test akceptacyjny etapu 17 (desktop + telefon) na wzorcu `kosztorys-dom-pietrowy` (dom piętrowy
 * z meblami, garaż, ogrodzenie, plan budowy z E16-05; cennik, założenia i warianty FIKCYJNE wstrzyknięte
 * w teście). „Dziś” = 2027-09-15 (zegar zamrożony). Oczekiwane kwoty z niezależnego skryptu
 * `tests/wzorcowe/kosztorys-dom-pietrowy-licz.py` (`.oczekiwane.json`, pliki `.csv`).
 *  1. Od zera: utwórz kosztorys → region → stawki → ceny → wariant → wydatek ze skanem → wykres →
 *     CSV/PDF → zapis/odczyt bez zmian → cofnij.
 *  2. Pełny wzorzec: sumy, ceny z datą i źródłem albo „brak ceny”, budżet vs wydatki z wykresem, warianty,
 *     CSV = pliki wzorcowe bajt w bajt, PDF, zapis/odczyt bez zmian, cofnij.
 *  3. Wyłącznik kosztorysu. 4. JS startowy ≤ 490 kB.
 */

const NAZWA = 'kosztorys-dom-pietrowy';
const bajty = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url));
const wzor = (n: string) => bajty(n).toString('utf8');

interface Sumy {
  nettoGr: number;
  vatGr: number;
  bruttoGr: number;
}
interface KrokSciezki {
  razem: Sumy;
  bezCeny: number;
  bezStawki: number;
  pozycji: number;
}
interface Koszty {
  region: string;
  prices: Record<string, { amount: number; includesVat: boolean; date: string }>;
  vatRates: Record<string, number>;
  variants: Record<string, string>;
  expenses: {
    id: string;
    amount: number;
    description: string;
    photos: string[];
    stageId: string;
    date: string;
  }[];
}
interface Plik {
  objects: unknown[];
  construction?: unknown;
  costs?: Koszty;
}

const WZORZEC = JSON.parse(wzor(`${NAZWA}.planer.json`)) as Plik & Record<string, unknown>;
const CENNIK: unknown = JSON.parse(wzor(`${NAZWA}.ceny-fikcyjne.json`));
const WARIANTY: unknown = JSON.parse(wzor(`${NAZWA}.warianty-fikcyjne.json`));
const OCZEKIWANE = JSON.parse(wzor(`${NAZWA}.oczekiwane.json`)) as {
  dzis: string;
  przedmiar: { zalozenia: Record<string, number> };
  kosztorys: {
    bezCeny: string[];
    bezStawki: string[];
    pozycje: ({ klucz: string; etap: string; cenaGr: number | null } & Sumy)[];
    etapy: Record<string, Sumy>;
    razem: Sumy;
  };
  warianty: {
    grupaId: string;
    warianty: {
      wariantId: string;
      bruttoGr: number | null;
      wybrany: boolean;
      roznicaDoWybranegoGr: number | null;
      sumaKosztorysuBruttoGr?: number;
    }[];
  }[];
  budzet: {
    etapy: {
      etap: string;
      planGr: number | null;
      wydatkiGr: number;
      odchylenieGr: number | null;
    }[];
    razem: { planGr: number; wydatkiGr: number };
    oszczednosci: unknown[];
  };
  sciezkaE2e: {
    poUtworzeniu: KrokSciezki;
    poRegionie: KrokSciezki;
    poStawkach: KrokSciezki;
    poCenieDrzwi: KrokSciezki & { cenaGr: number; wiersz: string; bruttoWierszaGr: number };
    poCenieFurtki: KrokSciezki & { cenaGr: number };
    poWariancie: KrokSciezki & { grupaId: string; wariantId: string; roznicaGr: number };
  };
  csv: { kosztorys: string; wydatki: string; budzet: string };
};
const DZIS = OCZEKIWANE.dzis;
/** Założenia przedmiaru wzorca — te same, z którymi liczył skrypt. */
const ZALOZENIA = {
  id: 'zalozenia-testowe',
  wersja: '0.1.0',
  zweryfikowane: false,
  uwaga: 'Założenia testowe.',
  ...OCZEKIWANE.przedmiar.zalozenia,
};
/** Ten sam dom, garaż, ogrodzenie i plan budowy — bez kosztorysu (powstaje w teście). */
const BEZ_KOSZTORYSU = (() => {
  const kopia = structuredClone(WZORZEC);
  delete kopia.costs;
  return JSON.stringify(kopia);
})();
/** Najmniejszy poprawny PNG (1 × 1 px). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const panel = (page: Page) => page.getByTestId('kosztorys');
const sekcja = (page: Page) => page.getByTestId('budzet-wydatki');
const formularz = (page: Page) => sekcja(page).getByTestId('formularz-wydatku');
const wydatki = (page: Page) => sekcja(page).getByTestId('wydatek');
const eksport = (page: Page) => panel(page).getByTestId('eksport-kosztorysu');
const wiersz = (page: Page, klucz: string) =>
  panel(page).locator(`[data-testid="wiersz-kosztorysu"][data-klucz="${klucz}"]`);
const karta = (page: Page, id: string) =>
  panel(page).getByTestId('warianty').locator(`[data-testid="wariant"][data-wariant="${id}"]`);
const gr = async (l: Locator, atrybut = 'data-gr') => Number(await l.getAttribute(atrybut));
const tresc = async (d: Download) => readFileSync((await d.path()) ?? '');

async function start(page: Page, plik: string, opcje: { podmiana?: boolean } = {}) {
  await page.clock.setFixedTime(new Date(`${DZIS}T10:00:00`));
  if (opcje.podmiana !== false) {
    await page.addInitScript(
      (d) => {
        (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
      },
      { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
    );
  }
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytajPlik(page, `${NAZWA}.planer.json`, plik);
}

async function wczytajPlik(page: Page, nazwa: string, tekst: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: nazwa,
    mimeType: 'application/json',
    buffer: Buffer.from(tekst),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

/** „Zapisz plik” z potwierdzeniem RODO (plik ma wykonawców i notatnik, a potem także wydatki). */
async function zapisz(page: Page): Promise<{ tekst: string; dane: Plik }> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const okno = page.getByRole('alertdialog');
  await expect(okno).toBeVisible();
  await okno.getByRole('button', { name: 'Zapisz plik' }).click();
  const tekst = (await tresc(await pobieranie)).toString('utf8');
  return { tekst, dane: JSON.parse(tekst) as Plik };
}

async function otworzEtap(page: Page, etap: string) {
  const przycisk = panel(page).getByTestId(`etap-kosztorysu-${etap}`).getByRole('button').first();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
}

/** Sumy panelu (netto, VAT, brutto) — z ponawianiem, bo panel przelicza się po operacji. */
async function oczekujSum(page: Page, s: Sumy, opis: string) {
  await expect
    .poll(
      async () => ({
        nettoGr: await gr(panel(page).getByTestId('suma-netto')),
        vatGr: await gr(panel(page).getByTestId('suma-vat')),
        bruttoGr: await gr(panel(page).getByTestId('suma-brutto')),
      }),
      { message: opis },
    )
    .toEqual(s);
}

async function pobierz(page: Page, nazwa: string): Promise<Download> {
  const pobieranie = page.waitForEvent('download');
  await eksport(page).getByRole('button', { name: nazwa, exact: true }).click();
  return pobieranie;
}

/** Nazwy stawek w etykietach panelu (klucz w pliku projektu → nazwa po polsku). */
const NAZWA_STAWKI: Record<string, string> = {
  'vat-podstawowa': 'podstawowa',
  'vat-obnizona-budownictwo': 'obniżona — budownictwo mieszkaniowe',
};

async function wpiszStawke(page: Page, klucz: string, procent: string) {
  const pole = panel(page)
    .getByTestId(`stawka-${klucz}`)
    .getByLabel(`Stawka VAT (%): ${NAZWA_STAWKI[klucz] ?? klucz}`, { exact: true });
  await pole.fill(procent);
  await pole.press('Enter');
  await expect(panel(page).getByTestId(`stawka-${klucz}`).getByTestId('zrodlo-stawki')).toHaveText(
    'wpisana przez Ciebie',
  );
}

/** Wiersze CSV (bez BOM); pola bez średników i cudzysłowów — wystarczy podział. */
function wierszeCsv(plik: Buffer): string[][] {
  const tekst = plik.toString('utf8');
  expect(tekst.charCodeAt(0)).toBe(0xfeff);
  expect(tekst.endsWith('\r\n')).toBe(true);
  expect(tekst).not.toContain('"');
  return tekst
    .slice(1, -2)
    .split('\r\n')
    .map((w) => w.split(';'));
}
const grosze = (t: string) => {
  const [c = '', u = ''] = t.split(',');
  return Number(c) * 100 + Number(u.padEnd(2, '0'));
};

test('od zera: utwórz kosztorys → region → stawki → ceny → wariant → wydatek ze skanem → wykres → CSV/PDF → zapis/odczyt → cofnij', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const S = OCZEKIWANE.sciezkaE2e;
  await start(page, BEZ_KOSZTORYSU);

  // 1. Utwórz kosztorys: region „cała Polska”, bez stawek VAT — wszystko w netto, kosztorys niepełny.
  await panel(page).getByRole('button', { name: 'Utwórz kosztorys' }).click();
  await expect(panel(page).getByTestId('suma-brutto')).toBeVisible();
  await expect(panel(page).getByTestId('zastrzezenie-kosztorysu')).toContainText(
    'nie zastępuje kosztorysu inwestorskiego ani oferty wykonawcy',
  );
  await oczekujSum(page, S.poUtworzeniu.razem, 'po utworzeniu');
  const niepelny = panel(page).getByTestId('kosztorys-niepelny');
  await expect(niepelny).toContainText('Kosztorys niepełny');
  await expect(niepelny).toContainText(
    new RegExp(`${S.poUtworzeniu.bezStawki} pozycj[aei] bez stawki VAT`),
  );
  await expect(panel(page).getByTestId('bez-ceny')).toContainText(
    new RegExp(`${S.poUtworzeniu.bezCeny} pozycj[aei] bez ceny`),
  );

  // 2. Region: ceny regionu wygrywają z cenami „cała Polska”.
  await panel(page).getByRole('combobox', { name: 'Region cen' }).selectOption('14');
  await oczekujSum(page, S.poRegionie.razem, 'po zmianie regionu');

  // 3. Stawki VAT wpisane przez użytkownika (fikcyjne 11 % i 7 %).
  await wpiszStawke(page, 'vat-podstawowa', '11');
  await wpiszStawke(page, 'vat-obnizona-budownictwo', '7');
  await oczekujSum(page, S.poStawkach.razem, 'po wpisaniu stawek');
  await expect(niepelny).not.toContainText('pozycji bez stawki VAT');

  // 4. Ceny: nadpisanie ceny z cennika (plakietka „Twoja”, data = dziś) i cena pozycji „brak ceny”.
  await otworzEtap(page, 'stan-surowy-zamkniety');
  const drzwi = wiersz(page, S.poCenieDrzwi.wiersz);
  await expect(drzwi.getByTestId('plakietka-ceny')).toHaveText('przykładowa — sprawdź');
  const cenaDrzwi = drzwi.getByLabel(/^Cena jednostkowa \(zł\):/);
  // Pole po fokusie przechodzi z postaci sformatowanej na edycyjną („1500,00”) — jak użytkownik:
  // najpierw fokus, potem wpisanie (wzór: kosztorys-panel.spec „wpisanie ceny”).
  await cenaDrzwi.focus();
  await expect(cenaDrzwi).toHaveValue('1500,00');
  await cenaDrzwi.fill('1 234,56');
  await cenaDrzwi.press('Enter');
  await expect(drzwi).toHaveAttribute('data-brutto-gr', String(S.poCenieDrzwi.bruttoWierszaGr));
  await expect(drzwi.getByTestId('plakietka-ceny')).toHaveText('Twoja');
  await expect(drzwi).toContainText(DZIS);
  await oczekujSum(page, S.poCenieDrzwi.razem, 'po cenie drzwi');

  await panel(page)
    .getByTestId('bez-ceny')
    .getByRole('button', { name: 'Przejdź do pierwszej' })
    .click();
  const furtka = wiersz(page, OCZEKIWANE.kosztorys.bezCeny[0] ?? '');
  await expect(furtka.getByTestId('plakietka-ceny')).toHaveText('brak ceny');
  const cenaFurtki = furtka.getByLabel(/^Cena jednostkowa \(zł\):/);
  await expect(cenaFurtki).toBeFocused();
  await cenaFurtki.fill('950');
  await cenaFurtki.press('Enter');
  await oczekujSum(page, S.poCenieFurtki.razem, 'po cenie furtki');
  await expect(niepelny).toHaveCount(0);

  // 5. Wariant: wybór zmienia sumę o różnicę pokazaną w tabeli.
  const blacha = karta(page, S.poWariancie.wariantId);
  expect(await gr(blacha.getByTestId('roznica-wariantu'))).toBe(S.poWariancie.roznicaGr);
  await blacha.getByRole('button', { name: /^Wybierz wariant: Blacha/ }).click();
  await expect(blacha).toHaveAttribute('data-wybrany', 'true');
  await oczekujSum(page, S.poWariancie.razem, 'po wyborze wariantu');
  // Wariant bez ceny: „brak ceny”, nie 0.
  await expect(
    karta(page, 'w-okna-trzyszybowe').locator(
      '[data-testid="koszt-wariantu"][data-brak-ceny="true"]',
    ),
  ).toHaveCount(1);

  // 6. Wydatek ze skanem (domyślnie dziś i bieżący etap z planu budowy) i wykres.
  await expect(sekcja(page)).toBeVisible();
  expect(await gr(sekcja(page).getByTestId('wydatki-razem'))).toBe(0);
  await formularz(page)
    .getByTestId('skan-plik')
    .setInputFiles({ name: 'paragon.png', mimeType: 'image/png', buffer: PNG });
  await expect(formularz(page).getByTestId('miniatura')).toBeVisible();
  await formularz(page).getByLabel('Kwota wydatku (zł)').fill('123,45');
  await formularz(page).getByLabel('Opis wydatku').fill('Paragon akceptacyjny');
  await formularz(page).getByRole('button', { name: 'Dodaj wydatek' }).click();
  const wydatek = wydatki(page).filter({ hasText: 'Paragon akceptacyjny' });
  await expect(wydatek).toHaveAttribute('data-amount', '12345');
  await expect(wydatek.getByTestId('miniatura')).toBeVisible();
  await expect(wydatek.locator('time')).toHaveAttribute('datetime', DZIS);
  expect(await gr(sekcja(page).getByTestId('wydatki-razem'))).toBe(12345);

  const wykres = sekcja(page).getByTestId('wykres-budzetu');
  await expect(wykres).toHaveAttribute('role', 'img');
  const maks = await gr(wykres, 'data-max-gr');
  const wys = await gr(wykres, 'data-wysokosc-px');
  const slupek = sekcja(page).locator('[data-testid="slupek-wydatki"][data-wydatki="12345"]');
  await expect(slupek).toHaveCount(1);
  expect(Math.abs((await gr(slupek, 'height')) - (12345 / maks) * wys)).toBeLessThanOrEqual(1);
  // Plan etapów pochodzi z kosztorysu: suma planów = suma brutto kosztorysu.
  expect(await gr(sekcja(page).getByTestId('razem-budzet').locator('dd').nth(0))).toBe(
    S.poWariancie.razem.bruttoGr,
  );

  // 7. Eksport: CSV kosztorysu (suma kolumn = sumy panelu), CSV wydatków po ostrzeżeniu, PDF.
  const csv = await pobierz(page, 'Pobierz CSV: kosztorys');
  expect(csv.suggestedFilename()).toMatch(new RegExp(`^kosztorys-[\\w.-]+-${DZIS}\\.csv$`));
  const [naglowek = [], ...dane] = wierszeCsv(await tresc(csv));
  expect(dane).toHaveLength(S.poWariancie.pozycji);
  for (const w of dane) expect(w).toHaveLength(naglowek.length);
  const suma = (n: string) => dane.reduce((s, w) => s + grosze(w[naglowek.indexOf(n)] ?? ''), 0);
  expect({
    nettoGr: suma('Netto (zł)'),
    vatGr: suma('VAT (zł)'),
    bruttoGr: suma('Brutto (zł)'),
  }).toEqual(S.poWariancie.razem);

  await eksport(page).getByRole('button', { name: 'Pobierz CSV: wydatki', exact: true }).click();
  const rodo = page.getByRole('alertdialog');
  await expect(rodo).toContainText('RODO');
  const pobieranieWydatkow = page.waitForEvent('download');
  await rodo.getByRole('button', { name: 'Pobierz plik' }).click();
  const csvWydatkow = (await tresc(await pobieranieWydatkow)).toString('utf8');
  expect(csvWydatkow.trimEnd().split('\r\n')).toHaveLength(2);
  expect(csvWydatkow).toContain(`${DZIS};`);
  expect(csvWydatkow).toContain(';wydatek;Paragon akceptacyjny;');
  expect(csvWydatkow).toContain(';123,45;tak;');

  const pdf = await pobierz(page, 'Pobierz PDF');
  expect(pdf.suggestedFilename()).toMatch(new RegExp(`^kosztorys-[\\w.-]+-${DZIS}\\.pdf$`));
  const plikPdf = await tresc(pdf);
  expect(plikPdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect((await PDFDocument.load(plikPdf)).getPageCount()).toBeGreaterThan(1);

  // 8. Zapis i odczyt bez zmian: w pliku stan kosztorysu z kroków 1–6, skan tylko jako id.
  const zapis = await zapisz(page);
  const costs = zapis.dane.costs;
  expect(costs?.region).toBe('14');
  expect(costs?.vatRates).toEqual({ 'vat-podstawowa': 1100, 'vat-obnizona-budownictwo': 700 });
  expect(costs?.variants).toEqual({ [S.poWariancie.grupaId]: S.poWariancie.wariantId });
  expect(costs?.prices['drzwi-zewnetrzne-material']).toMatchObject({
    amount: S.poCenieDrzwi.cenaGr,
    includesVat: false,
    date: DZIS,
  });
  expect(costs?.prices['furtka-komplet']).toMatchObject({
    amount: S.poCenieFurtki.cenaGr,
    includesVat: false,
    date: DZIS,
  });
  expect(Object.keys(costs?.prices ?? {})).toHaveLength(2);
  expect(costs?.expenses).toHaveLength(1);
  expect(costs?.expenses[0]).toMatchObject({
    amount: 12345,
    description: 'Paragon akceptacyjny',
    date: DZIS,
  });
  expect(costs?.expenses[0]?.photos).toHaveLength(1);
  expect(costs?.expenses[0]?.photos[0]).toMatch(/^zdj-/);
  expect(zapis.tekst).not.toContain('data:');
  expect(zapis.dane.objects).toEqual(WZORZEC.objects);
  expect(zapis.dane.construction).toEqual(WZORZEC.construction);

  await wczytajPlik(page, 'zapis.planer.json', zapis.tekst);
  await oczekujSum(page, S.poWariancie.razem, 'po ponownym wczytaniu');
  await expect(karta(page, S.poWariancie.wariantId)).toHaveAttribute('data-wybrany', 'true');
  const poOdczycie = wydatki(page).filter({ hasText: 'Paragon akceptacyjny' });
  await expect(poOdczycie.getByTestId('miniatura')).toBeVisible();
  expect((await zapisz(page)).dane).toEqual(zapis.dane);

  // 9. Cofnij: usunięty wydatek wraca ze skanem; zmiana wariantu cofa się jedną operacją.
  await poOdczycie.getByRole('button', { name: /^Usuń wydatek/ }).click();
  await expect(wydatki(page)).toHaveCount(0);
  expect(await gr(sekcja(page).getByTestId('wydatki-razem'))).toBe(0);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(
    wydatki(page).filter({ hasText: 'Paragon akceptacyjny' }).getByTestId('miniatura'),
  ).toBeVisible();
  expect(await gr(sekcja(page).getByTestId('wydatki-razem'))).toBe(12345);
  expect((await zapisz(page)).dane).toEqual(zapis.dane);

  await karta(page, 'w-dachowka')
    .getByRole('button', { name: /^Wybierz wariant: Dachówka/ })
    .click();
  await oczekujSum(page, S.poCenieFurtki.razem, 'po powrocie do dachówki');
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await oczekujSum(page, S.poWariancie.razem, 'po cofnięciu wyboru wariantu');
  expect((await zapisz(page)).dane).toEqual(zapis.dane);
});

test('pełny wzorzec: sumy, ceny, budżet z wykresem, warianty, CSV bajt w bajt, PDF, zapis/odczyt, cofnij', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const K = OCZEKIWANE.kosztorys;
  await start(page, JSON.stringify(WZORZEC));

  // Kosztorys: sumy i etapy co do grosza; niepełny (furtka bez ceny, pozycja własna bez stawki).
  await expect(panel(page).getByTestId('suma-brutto')).toBeVisible();
  await oczekujSum(page, K.razem, 'sumy wzorca');
  for (const [etap, s] of Object.entries(K.etapy)) {
    const naglowek = panel(page)
      .getByTestId(`etap-kosztorysu-${etap}`)
      .locator('button span[data-gr]');
    expect(await gr(naglowek), etap).toBe(s.bruttoGr);
  }
  const niepelny = panel(page).getByTestId('kosztorys-niepelny');
  await expect(niepelny).toContainText(new RegExp(`${K.bezCeny.length} pozycj[aei] bez ceny`));
  await expect(niepelny).toContainText(
    new RegExp(`${K.bezStawki.length} pozycj[aei] bez stawki VAT`),
  );

  // Ceny z datą i źródłem albo „brak ceny”: nadpisanie użytkownika, cena regionu, cena „cała Polska”.
  const pozycja = (klucz: string) => {
    const p = K.pozycje.find((x) => x.klucz === klucz);
    if (!p) throw new Error(`Brak pozycji ${klucz}`);
    return p;
  };
  const sprawdzWiersz = async (klucz: string, plakietka: string, teksty: string[]) => {
    const p = pozycja(klucz);
    await otworzEtap(page, p.etap);
    const w = wiersz(page, klucz);
    await expect(w, klucz).toHaveAttribute('data-brutto-gr', String(p.bruttoGr));
    await expect(w.getByTestId('plakietka-ceny'), klucz).toHaveText(plakietka);
    if (p.cenaGr !== null) expect(await gr(w.getByTestId('cena-jednostkowa'))).toBe(p.cenaGr);
    for (const t of teksty) await expect(w, klucz).toContainText(t);
  };
  await sprawdzWiersz('dom-1/okna/dom-1-parter|okna-material', 'Twoja', [
    '2027-08-01',
    'oferta (fikcyjna)',
  ]);
  await sprawdzWiersz('garaz-1/okna|okna-robocizna', 'przykładowa — sprawdź', [
    '2026-05-01',
    'Wartość fikcyjna do testów',
  ]);
  await sprawdzWiersz('garaz-1/dach|dach-robocizna', 'przykładowa — sprawdź', ['2026-01-01']);
  await sprawdzWiersz('ogrodzenie-1/ogrodzenie|ogrodzenie-robocizna', 'Twoja', ['2027-08-04']);
  await sprawdzWiersz(K.bezCeny[0] ?? '', 'brak ceny', []);

  // Budżet vs wydatki per etap: tabela, sumy, wykres (przekroczenie także tekstem).
  const B = OCZEKIWANE.budzet;
  await expect(sekcja(page)).toBeVisible();
  expect(await gr(sekcja(page).getByTestId('razem-budzet').locator('dd').nth(0))).toBe(
    B.razem.planGr,
  );
  expect(await gr(sekcja(page).getByTestId('wydatki-razem'))).toBe(B.razem.wydatkiGr);
  for (const e of B.etapy) {
    const w = sekcja(page).locator(`[data-testid="wiersz-budzetu"][data-etap="${e.etap}"]`);
    await expect(w, e.etap).toBeVisible();
    const komorki = w.locator('td[data-gr]');
    expect(await gr(komorki.nth(0)), `plan ${e.etap}`).toBe(e.planGr ?? 0);
    expect(await gr(komorki.nth(1)), `wydatki ${e.etap}`).toBe(e.wydatkiGr);
  }
  const wykres = sekcja(page).getByTestId('wykres-budzetu');
  const maks = await gr(wykres, 'data-max-gr');
  const wys = await gr(wykres, 'data-wysokosc-px');
  for (const e of B.etapy.filter((x) => x.planGr !== null)) {
    const s = sekcja(page).locator(`[data-testid="slupek-etapu"][data-etap="${e.etap}"]`);
    await expect(s, e.etap).toHaveCount(1);
    const plan = s.getByTestId('slupek-plan');
    const wyd = s.getByTestId('slupek-wydatki');
    expect(await gr(plan, 'data-plan'), e.etap).toBe(e.planGr);
    expect(await gr(wyd, 'data-wydatki'), e.etap).toBe(e.wydatkiGr);
    expect(Math.abs((await gr(plan, 'height')) - ((e.planGr ?? 0) / maks) * wys)).toBeLessThan(
      1.01,
    );
    expect(Math.abs((await gr(wyd, 'height')) - (e.wydatkiGr / maks) * wys)).toBeLessThan(1.01);
    await expect(s.getByTestId('slupek-przekroczenie'), e.etap).toHaveCount(
      (e.odchylenieGr ?? 0) > 0 ? 1 : 0,
    );
  }
  // projekt: 18 909,57 − 18 000,00 = +909,57 zł (ręcznie).
  expect(B.etapy.find((e) => e.etap === 'projekt')?.odchylenieGr).toBe(90957);
  await expect(
    sekcja(page).locator('[data-testid="wiersz-budzetu"][data-etap="projekt"]'),
  ).toContainText('przekroczenie +909,57');
  await expect(sekcja(page).getByTestId('oszczednosci').locator('li')).toHaveCount(
    B.oszczednosci.length,
  );
  await expect(wydatki(page).first()).toBeVisible();

  // Warianty: koszt dla tego domu i różnica do wybranego; wariant bez ceny to „brak ceny”.
  for (const g of OCZEKIWANE.warianty) {
    for (const w of g.warianty) {
      const k = karta(page, w.wariantId);
      await expect(k, w.wariantId).toHaveAttribute('data-wybrany', String(w.wybrany));
      const koszt = k.getByTestId('koszt-wariantu');
      if (w.bruttoGr === null) {
        await expect(koszt, w.wariantId).toHaveAttribute('data-brak-ceny', 'true');
        await expect(koszt).toContainText('brak ceny');
      } else {
        expect(await gr(koszt), w.wariantId).toBe(w.bruttoGr);
        if (!w.wybrany) {
          expect(await gr(k.getByTestId('roznica-wariantu')), w.wariantId).toBe(
            w.roznicaDoWybranegoGr,
          );
        }
      }
    }
  }

  // Źródła tez, czasu i trwałości: odnośniki w nowej karcie; bez danych pole jest ukryte.
  const zrodla = panel(page).getByTestId('warianty').getByTestId('zrodlo-wariantu');
  await expect(zrodla).toHaveCount(4);
  for (const l of await zrodla.all()) {
    await expect(l).toHaveAttribute('href', /^https:\/\/example\.com\/e17\//);
    await expect(l).toHaveAttribute('target', '_blank');
    await expect(l).toHaveAttribute('rel', /noopener/);
    await expect(l).toHaveAttribute('rel', /noreferrer/);
  }
  await expect(karta(page, 'w-blacha')).toContainText('Teza fikcyjna: lżejsze pokrycie (test)');
  await expect(karta(page, 'w-dachowka').getByTestId('czas-wariantu')).toContainText('5–10 dni');
  // E23-03b: puste pola opisu są ukryte (bez wiersza „brak danych”).
  await expect(karta(page, 'w-blacha').getByTestId('czas-wariantu')).toHaveCount(0);
  await expect(karta(page, 'w-robocizna').getByTestId('trwalosc-wariantu')).toHaveCount(0);

  // Eksport: CSV kosztorysu, budżetu i wydatków = pliki wzorcowe bajt w bajt; PDF.
  // Katalog mebli doczytuje się asynchronicznie (bez niego wiersze mebli mają uwagę) — stąd ponawianie.
  await expect(async () => {
    const d = await pobierz(page, 'Pobierz CSV: kosztorys');
    expect((await tresc(d)).toString('utf8')).toBe(wzor(OCZEKIWANE.csv.kosztorys));
  }).toPass({ timeout: 20_000 });
  const csvBudzetu = await pobierz(page, 'Pobierz CSV: budżet');
  expect(csvBudzetu.suggestedFilename()).toMatch(
    new RegExp(`^kosztorys-[\\w.-]+-${DZIS}-budzet\\.csv$`),
  );
  expect((await tresc(csvBudzetu)).equals(bajty(OCZEKIWANE.csv.budzet))).toBe(true);

  let pobrano = 0;
  const licz = () => pobrano++;
  page.on('download', licz);
  await eksport(page).getByRole('button', { name: 'Pobierz CSV: wydatki', exact: true }).click();
  const rodo = page.getByRole('alertdialog');
  await expect(rodo).toContainText('RODO');
  await rodo.getByRole('button', { name: 'Anuluj' }).click();
  await expect(rodo).toBeHidden();
  expect(pobrano).toBe(0);
  page.off('download', licz);
  await eksport(page).getByRole('button', { name: 'Pobierz CSV: wydatki', exact: true }).click();
  const pobieranieWydatkow = page.waitForEvent('download');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz plik' }).click();
  const csvWydatkow = await pobieranieWydatkow;
  expect((await tresc(csvWydatkow)).equals(bajty(OCZEKIWANE.csv.wydatki))).toBe(true);

  const pdf = await pobierz(page, 'Pobierz PDF');
  const plikPdf = await tresc(pdf);
  expect(plikPdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect((await PDFDocument.load(plikPdf)).getPageCount()).toBeGreaterThan(1);

  // Zapis i odczyt bez zmian: kosztorys, obiekty i plan budowy w pliku = wzorzec.
  const zapis = await zapisz(page);
  expect(zapis.dane.costs).toEqual(WZORZEC.costs);
  expect(zapis.dane.objects).toEqual(WZORZEC.objects);
  expect(zapis.dane.construction).toEqual(WZORZEC.construction);
  expect(zapis.tekst).not.toContain('data:');
  await wczytajPlik(page, 'zapis.planer.json', zapis.tekst);
  await oczekujSum(page, K.razem, 'po ponownym wczytaniu');
  expect((await zapisz(page)).dane).toEqual(zapis.dane);

  // Cofnij: wybór wariantu zmienia sumę do wartości z ręcznego wyliczenia, jedno „Cofnij” przywraca.
  const dachowka = OCZEKIWANE.warianty
    .find((g) => g.grupaId === 'g-dach')
    ?.warianty.find((w) => w.wariantId === 'w-dachowka');
  if (dachowka?.sumaKosztorysuBruttoGr === undefined) throw new Error('Brak wariantu wzorca');
  await karta(page, 'w-dachowka')
    .getByRole('button', { name: /^Wybierz wariant: Dachówka/ })
    .click();
  await expect
    .poll(() => gr(panel(page).getByTestId('suma-brutto')))
    .toBe(dachowka.sumaKosztorysuBruttoGr);
  expect(dachowka.sumaKosztorysuBruttoGr - K.razem.bruttoGr).toBe(dachowka.roznicaDoWybranegoGr);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await oczekujSum(page, K.razem, 'po cofnięciu');
  expect((await zapisz(page)).dane.costs).toEqual(WZORZEC.costs);
});

test('wyłącznik kosztorysu: brak panelu, plik z kosztorysem wczytuje się i zapisuje bez utraty danych', async ({
  page,
}) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page.addInitScript(() => {
    (
      window as unknown as { __PLANER_KOSZTORYS_WLACZONY__: boolean }
    ).__PLANER_KOSZTORYS_WLACZONY__ = false;
  });
  await start(page, JSON.stringify(WZORZEC), { podmiana: false });
  await page.waitForTimeout(2500); // panele doczytują się po pierwszej interakcji albo po 2 s
  await expect(panel(page)).toHaveCount(0);
  await expect(sekcja(page)).toHaveCount(0);
  await expect(page.getByTestId('eksport-kosztorysu')).toHaveCount(0);
  await expect(page.getByTestId('plan-budowy')).toBeVisible();
  const zapis = await zapisz(page);
  expect(zapis.dane.costs).toEqual(WZORZEC.costs);
  expect(zapis.dane.objects).toEqual(WZORZEC.objects);
  expect(bledy).toEqual([]);
});

test('budżet: JS startowy ≤ 490 kB (kosztorys, cennik, CSV i PDF poza startem)', async ({
  browser,
}, testInfo) => {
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
