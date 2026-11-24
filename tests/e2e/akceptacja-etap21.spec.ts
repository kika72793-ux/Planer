import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';
import { tekstPdf } from './tekstPdf';

/*
 * E21-07 — test akceptacyjny etapu 21 (listy kontrolne i funkcje włączane przez użytkownika), desktop + telefon.
 * Wzorzec `listy-dom-pietrowy` (`ceny-dom-pietrowy` z E18-04 + `checks` ze wszystkich 17 etapów treści list)
 * z ręcznie policzonym `listy-dom-pietrowy.oczekiwane.json` (skrypt Pythona, bez kodu aplikacji).
 * „Dziś” = 2027-09-15 (zegar zamrożony); cennik i warianty kosztorysu FIKCYJNE (jak w akceptacja-etap18).
 *  1. Scenariusz od zera: bez preferencji jak przed etapem → „Ustawienia → Funkcje” → „Prosty” → karta „Co teraz”
 *     → odhaczenie z notatką i zdjęciem → wydatek przy punkcie → cena planowana → PDF listy → wyłączenie `listy`
 *     i `kosztorys` („Zapisz plik” bajt w bajt) → włączenie (dane wracają) → „Ekspert” (skróty, szczegóły) → Cofnij.
 *  2. Wzorzec: postęp 17 etapów, „co teraz”, ceny punktów i budżet = oczekiwane; zapis pliku schematu 18 bez zmian;
 *     wyłączenie/włączenie funkcji nie zmienia pliku; Cofnij.
 *  3. Offline po instalacji service workera (listy w precache).
 *  4. Budżet JS startowego: suma z `dist/index.html` ≤ 487 088 B, pomiar sieci ≤ 490 000 B.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const dane = (n: string) =>
  readFileSync(new URL(`../../dane/budowa/listy/${n}`, import.meta.url), 'utf8');
const NAZWA = 'listy-dom-pietrowy';
const TEKST_WZORCA = wzor(`${NAZWA}.planer.json`);
const WZORZEC = JSON.parse(TEKST_WZORCA) as {
  checks: { custom: { id: string; stageId: string }[] };
};
type Para = [string, string, string | null];
interface Oczekiwane {
  dzis: string;
  etapy: string[];
  postepEtapow: Record<string, { zrobione: number; obowiazujace: number; procent: number }>;
  postepCalosci: { zrobione: number; obowiazujace: number; procent: number };
  coTeraz: Record<string, Record<string, Para[]>>;
  ceny: Record<string, { planGr: number | null; wydatkiGr: number; podwojne: boolean }>;
  budzet: { etapy: { etap: string; planGr: number | null; wydatkiGr: number }[] };
}
const OCZ = JSON.parse(wzor(`${NAZWA}.oczekiwane.json`)) as Oczekiwane;
const KOSZT = JSON.parse(wzor('ceny-dom-pietrowy.oczekiwane.json')) as {
  przedmiar: { zalozenia: Record<string, number> };
};
const CENNIK: unknown = JSON.parse(wzor('kosztorys-dom-pietrowy.ceny-fikcyjne.json'));
const WARIANTY: unknown = JSON.parse(wzor('kosztorys-dom-pietrowy.warianty-fikcyjne.json'));
const ZALOZENIA = {
  id: 'zalozenia-testowe',
  wersja: '0.1.0',
  zweryfikowane: false,
  uwaga: 'Założenia testowe.',
  ...KOSZT.przedmiar.zalozenia,
};
const INDEKS = (
  JSON.parse(dane('indeks.json')) as { etapy: { id: string; nazwa: string; rodzaj: string }[] }
).etapy;
const NAZWY = Object.fromEntries(INDEKS.map((e) => [e.id, e.nazwa])) as Record<string, string>;
const PIERWSZY_PROCESOWY = INDEKS.find((e) => e.rodzaj === 'proces');
const PUNKTY = new Map<string, { etap: string; tytul: string }>();
for (const e of INDEKS) {
  const lista = JSON.parse(dane(`${e.id}.json`)) as { punkty: { id: string; tytul: string }[] };
  for (const p of lista.punkty) PUNKTY.set(p.id, { etap: e.id, tytul: p.tytul });
}
for (const c of WZORZEC.checks.custom) {
  const t = (
    JSON.parse(TEKST_WZORCA) as { checks: { custom: { id: string; title: string }[] } }
  ).checks.custom.find((x) => x.id === c.id);
  PUNKTY.set(c.id, { etap: c.stageId, tytul: t?.title ?? c.id });
}
const KLUCZ = 'planer-dzialki:funkcje';
const WLASNA_DZIALKA = 'tests/wzorcowe/dom-pietrowy-pokoje-schody.planer.json';

test.use({ actionTimeout: 15_000 });
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const plan = (page: Page) => page.getByTestId('plan-budowy');
const listy = (page: Page) => page.getByTestId('listy-kontrolne');
const etap = (page: Page, id: string) => page.getByTestId(`etap-listy-${id}`);
const karta = (page: Page) => page.getByTestId('karta-co-teraz');
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ });
const opis = (p: { zrobione: number; obowiazujace: number; procent: number }) =>
  `${p.zrobione} z ${p.obowiazujace} (${p.procent}%)`;
const ladnaNazwa = (s: string) => s.replace(/[^\w.-]/g, '_');

/** Nasłuch wszystkich żądań kontekstu: obce = poza naszą domeną. */
function nasluchuj(page: Page, baseURL: string | undefined): string[] {
  const obce: string[] = [];
  const wlasny = new URL(baseURL ?? 'http://localhost').origin;
  page.context().on('request', (r) => {
    const url = r.url();
    if (/^(data|blob|about):/.test(url)) return;
    if (new URL(url).origin !== wlasny) obce.push(url);
  });
  return obce;
}

interface Opcje {
  /** Wczytaj wzorzec (domyślnie: czysty projekt z domem). */
  wzorzec?: boolean;
  pref?: unknown;
  sw?: boolean;
}

async function start(page: Page, o: Opcje = {}) {
  await page.clock.setFixedTime(new Date(`${OCZ.dzis}T12:00:00`));
  await page.addInitScript(
    ([kosztorys, pref, klucz, sw]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_KOSZTORYS__ = kosztorys;
      if (sw) localStorage.setItem('planer-sw', '1');
      if (pref !== null && localStorage.getItem(klucz as string) === null)
        localStorage.setItem(klucz as string, JSON.stringify(pref));
    },
    [
      { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
      o.pref ?? null,
      KLUCZ,
      o.sw === true,
    ] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (o.wzorzec === true) {
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: `${NAZWA}.planer.json`,
      mimeType: 'application/json',
      buffer: Buffer.from(TEKST_WZORCA),
    });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  }
}

/** „Zapisz plik”; przy danych osobowych (notatki, „kto”, wykonawcy) najpierw potwierdzenie RODO. */
async function zapiszPlik(page: Page): Promise<Buffer> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Zapisz plik' })
    .click({ timeout: 3000 })
    .catch(() => undefined);
  return readFileSync((await (await pobieranie).path()) ?? '');
}

async function otworzUstawienia(page: Page): Promise<Locator> {
  await klikNaglowka(page, 'Ustawienia');
  const okno = page.getByRole('dialog', { name: 'Ustawienia — funkcje' });
  await expect(okno).toBeVisible();
  return okno;
}
const zestaw = (okno: Locator, nazwa: RegExp) =>
  okno.getByRole('radiogroup', { name: 'Zestaw funkcji' }).getByRole('radio', { name: nazwa });
const przelacznik = (okno: Locator, nazwa: string) => okno.getByRole('switch', { name: nazwa });

async function otworzListy(page: Page) {
  if (!(await listy(page).isVisible())) {
    await plan(page).getByRole('tab', { name: 'Listy kontrolne' }).click();
  }
  await expect(listy(page).getByRole('list', { name: 'Etapy list kontrolnych' })).toBeVisible();
}
async function otworzEtap(page: Page, id: string): Promise<Locator> {
  await otworzListy(page);
  const e = etap(page, id);
  const przycisk = e.getByRole('button', { name: new RegExp(`^${NAZWY[id]}`) });
  await expect(przycisk).toBeVisible();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  return e;
}
const punkt = (e: Locator, id: string) => e.locator(`[data-punkt="${id}"]`);
async function szczegoly(e: Locator, id: string): Promise<Locator> {
  const p = punkt(e, id);
  const s = p.getByTestId('szczegoly-punktu');
  if ((await s.count()) === 0)
    await p.getByRole('button', { name: /^Termin, zdjęcie, notatka: / }).click();
  await expect(s).toBeVisible();
  return s;
}

/* ================================================================================================
 * 1. Scenariusz od zera (czysty projekt z domem, bez preferencji)
 * ============================================================================================== */

test('scenariusz: jak przed etapem → „Prosty” → „Co teraz” → odhaczenie z notatką i zdjęciem → wydatek → cena planowana → PDF → wyłączenie i włączenie → „Ekspert” → Cofnij', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const obce = nasluchuj(page, baseURL);
  await start(page);

  // (a) Bez preferencji aplikacja jak przed etapem: „Harmonogram” domyślny, listy to druga zakładka,
  //     karty „Co teraz” nie ma (zestaw „Pełny” i brak stanu list), nic nie zapisano w preferencjach.
  await expect(plan(page).getByRole('tab', { name: 'Harmonogram' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(plan(page).getByRole('tab', { name: 'Listy kontrolne' })).toHaveAttribute(
    'aria-selected',
    'false',
  );
  await expect(listy(page)).toHaveCount(0);
  await expect(page.getByTestId('karta-co-dalej')).toBeVisible();
  await expect(karta(page)).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KLUCZ)).toBeNull();
  await expect(cofnij(page)).toBeDisabled();

  // (b) „Ustawienia → Funkcje” → „Prosty”: preferencja per urządzenie, bez operacji w historii.
  let okno = await otworzUstawienia(page);
  await zestaw(okno, /Prosty/).click();
  await expect(zestaw(okno, /Prosty/)).toHaveAttribute('aria-checked', 'true');
  expect(
    await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), KLUCZ),
  ).toMatchObject({
    v: 1,
    z: 'prosty',
    p: 'prosty',
  });
  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);
  await expect(cofnij(page)).toBeDisabled();

  // (c) Na przykładowej działce karty „Co teraz” nie ma (jest zaproszenie); na własnej działce (plik bez list)
  //     karta ma 3 punkty: 2 z pierwszego etapu procesu i na końcu krytyczny punkt `finanse`.
  await page.keyboard.press('Shift');
  await expect(karta(page)).toHaveCount(0);
  await expect(page.getByTestId('co-teraz-przyklad')).toContainText(
    'To przykład. Wskaż swoją działkę',
  );
  await page.getByTestId('wybor-pliku').setInputFiles(WLASNA_DZIALKA);
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.keyboard.press('Shift');
  await expect(karta(page)).toBeVisible();
  const wiersze = karta(page).getByRole('listitem');
  await expect(wiersze).toHaveCount(3);
  const tytulyEtapu = (id: string) =>
    [...PUNKTY.values()].filter((p) => p.etap === id).map((p) => p.tytul);
  const wierszeTekst = await wiersze.evaluateAll((l) => l.map((e) => e.textContent ?? ''));
  for (const i of [0, 1]) {
    expect(
      tytulyEtapu(PIERWSZY_PROCESOWY?.id ?? '').some((t) => wierszeTekst[i]?.includes(t)),
      wierszeTekst[i],
    ).toBe(true);
  }
  expect(
    tytulyEtapu('finanse').some((t) => wierszeTekst[2]?.includes(t)),
    wierszeTekst[2],
  ).toBe(true);
  await expect(wiersze.nth(2)).toContainText(/ważne/i);
  await expect(cofnij(page)).toBeDisabled();
  const tytul = ((await wiersze.first().locator('input').getAttribute('aria-label')) ?? '').replace(
    /^Zrobione: /,
    '',
  );
  expect(tytul).not.toBe('');

  // (d) Odhaczenie z notatką i zdjęciem (przez „Pokaż” do panelu list).
  await karta(page)
    .getByRole('button', { name: `Pokaż na liście: ${tytul}` })
    .click();
  await expect(plan(page).getByRole('tab', { name: 'Listy kontrolne' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const kratka = listy(page).getByRole('checkbox', { name: tytul, exact: true });
  await expect(kratka).toBeFocused();
  await kratka.check();
  await expect(kratka).toBeChecked();
  const wiersz = listy(page)
    .locator('[data-testid="punkt-listy"]')
    .filter({ has: page.getByRole('checkbox', { name: tytul, exact: true }) });
  await expect(wiersz).toHaveCount(1);
  const idPunktu = (await wiersz.getAttribute('data-punkt')) ?? '';
  expect(idPunktu).not.toBe('');
  await wiersz.getByRole('button', { name: /^Notatka: / }).click();
  await wiersz.getByLabel('Notatka', { exact: true }).fill('Notatka e2e: sprawdzone z wykonawcą.');
  await wiersz.getByRole('button', { name: 'Zapisz notatkę' }).click();
  await expect(wiersz.getByTestId('skrot-stanu')).toContainText('Notatka e2e');
  const s = wiersz.getByTestId('szczegoly-punktu');
  await s
    .getByTestId('zdjecie-punktu-plik')
    .setInputFiles({ name: 'punkt.png', mimeType: 'image/png', buffer: PNG });
  await expect(s.getByTestId('miniatura')).toBeVisible();

  // (e) Wydatek przy punkcie (bez kosztorysu: kosztorys + wydatek jedną operacją).
  await s.getByRole('button', { name: 'Dodaj wydatek' }).click();
  const fw = s.getByRole('form', { name: 'Nowy wydatek punktu' });
  await fw.getByLabel('Opis wydatku').fill('Opłata za wypis');
  await fw.getByLabel('Kwota wydatku (zł)').fill('123,45');
  await fw.getByRole('button', { name: 'Zapisz wydatek' }).click();
  await expect(s.getByTestId('cena-wydatki')).toHaveAttribute('data-gr', '12345');

  // (f) Cena planowana (pozycja własna z powiązaniem z punktem).
  await s.getByRole('button', { name: 'Dodaj cenę planowaną' }).click();
  const fc = s.getByRole('form', { name: 'Nowa cena planowana punktu' });
  await fc.getByLabel('Cena planowana (zł)').fill('250,00');
  await fc.getByLabel('Kwota brutto czy netto').selectOption('brutto');
  await fc.getByRole('button', { name: 'Zapisz cenę planowaną' }).click();
  await expect(s.getByTestId('cena-planowana')).toHaveAttribute('data-gr', '25000');
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');

  // (g) PDF listy: etap punktu, zgoda RODO (notatka), tekst PDF z notatką i plakietką wersji roboczej.
  const eksport = page.getByTestId('eksport-list');
  await eksport.scrollIntoViewIfNeeded();
  await eksport.getByLabel('Zakres wydruku').selectOption(PUNKTY.get(idPunktu)?.etap ?? '');
  const pobranie = page.waitForEvent('download');
  await eksport.getByRole('button', { name: 'Pobierz PDF' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz plik' }).click();
  const pdf = readFileSync((await (await pobranie).path()) ?? '');
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  const tresc = await tekstPdf(pdf);
  expect(tresc).toContain('Notatka e2e');
  expect(tresc.toLowerCase()).toContain('wersja robocza');

  // (h) Wyłączenie `listy` i `kosztorys`: interfejs znika, „Zapisz plik” bajt w bajt jak przed wyłączeniem.
  const przed = await zapiszPlik(page);
  const planPrzed = JSON.parse(przed.toString('utf8')) as {
    checks: { state: Record<string, { notes?: string; photos?: string[] }> };
    costs: { expenses: { checkItemId?: string }[]; items: { checkItemId?: string }[] };
  };
  // Status punktu z listy kontrolnej procedury (E4-09) jest w `checklist`, notatka i zdjęcie w `checks`.
  expect(planPrzed.checks.state[idPunktu]?.notes).toContain('Notatka e2e');
  expect(planPrzed.checks.state[idPunktu]?.photos).toHaveLength(1);
  expect(planPrzed.costs.expenses.map((w) => w.checkItemId)).toEqual([idPunktu]);
  expect(planPrzed.costs.items.map((w) => w.checkItemId)).toEqual([idPunktu]);
  okno = await otworzUstawienia(page);
  await przelacznik(okno, 'Listy kontrolne').click();
  await przelacznik(okno, 'Kosztorys i wydatki').click();
  await expect(przelacznik(okno, 'Listy kontrolne')).toHaveAttribute('aria-checked', 'false');
  await expect(przelacznik(okno, 'Kosztorys i wydatki')).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);
  await expect(plan(page).getByRole('tab')).toHaveCount(0);
  await expect(listy(page)).toHaveCount(0);
  await expect(karta(page)).toHaveCount(0);
  await expect(page.getByTestId('kosztorys')).toHaveCount(0);
  await expect(page.getByTestId('budzet-wydatki')).toHaveCount(0);
  const wylaczone = await zapiszPlik(page);
  expect(wylaczone.equals(przed)).toBe(true);

  // (i) Włączenie: dane wracają, plik nadal bajt w bajt ten sam.
  okno = await otworzUstawienia(page);
  await przelacznik(okno, 'Listy kontrolne').click();
  await przelacznik(okno, 'Kosztorys i wydatki').click();
  await page.keyboard.press('Escape');
  await expect(plan(page).getByRole('tab', { name: 'Listy kontrolne' })).toBeVisible();
  await expect(page.getByTestId('kosztorys')).toBeVisible();
  await expect(page.getByTestId('budzet-wydatki')).toBeVisible();
  await otworzEtap(page, PUNKTY.get(idPunktu)?.etap ?? '');
  await expect(kratka).toBeChecked();
  await expect(wiersz.getByTestId('skrot-stanu')).toContainText('Notatka e2e');
  await wiersz.getByRole('button', { name: /^Termin, zdjęcie, notatka: / }).click();
  await expect(wiersz.getByTestId('cena-wydatki')).toHaveAttribute('data-gr', '12345');
  await expect(wiersz.getByTestId('cena-planowana')).toHaveAttribute('data-gr', '25000');
  const wlaczone = await zapiszPlik(page);
  expect(wlaczone.equals(przed)).toBe(true);

  // (j) „Ekspert”: skróty j/k/x i szczegóły w wierszu; „Cofnij” cofa odhaczenie skrótem.
  okno = await otworzUstawienia(page);
  await zestaw(okno, /Ekspert/).click();
  await page.keyboard.press('Escape');
  await expect(karta(page)).toHaveCount(0);
  const e = await otworzEtap(page, PUNKTY.get(idPunktu)?.etap ?? '');
  await expect(listy(page).locator('[data-poziom="ekspert"]')).toBeVisible();
  await expect(e.getByTestId('szczegol').first()).toBeVisible();
  const kratki = e.getByRole('checkbox');
  await kratki.first().focus();
  await page.keyboard.press('j');
  await expect(kratki.nth(1)).toBeFocused();
  await page.keyboard.press('k');
  await expect(kratki.first()).toBeFocused();
  await page.keyboard.press('j');
  const stanKratki = await kratki.nth(1).isChecked();
  const cofnijPrzed = await cofnij(page).isEnabled();
  await page.keyboard.press('x');
  expect(await kratki.nth(1).isChecked()).toBe(!stanKratki);
  await cofnij(page).click();
  expect(await kratki.nth(1).isChecked()).toBe(stanKratki);
  expect(await cofnij(page).isEnabled()).toBe(cofnijPrzed);
  const poEkspercie = await zapiszPlik(page);
  expect(poEkspercie.equals(przed)).toBe(true);

  // (k) Cofnięcie całej pracy punkt po punkcie wraca do projektu bez list i kosztów.
  for (let i = 0; i < 20 && (await cofnij(page).isEnabled()); i++) await cofnij(page).click();
  await expect(cofnij(page)).toBeDisabled();
  const czysty = JSON.parse((await zapiszPlik(page)).toString('utf8')) as Record<string, unknown>;
  expect(czysty['checks']).toBeUndefined();
  expect(czysty['costs']).toBeUndefined();
  expect(obce).toEqual([]);
});

/* ================================================================================================
 * 2. Wzorzec `listy-dom-pietrowy`: wyniki = oczekiwane
 * ============================================================================================== */

test('wzorzec: postęp 17 etapów, „co teraz”, ceny punktów i budżet = oczekiwane; plik schematu 18 bez zmian; Cofnij', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(300_000);
  const obce = nasluchuj(page, baseURL);
  const bledy: string[] = [];
  page.on('pageerror', (b) => bledy.push(b.message));
  await start(page, { wzorzec: true });

  // Karta „Co teraz” na pierwszym ekranie (zestaw „Pełny”, projekt ma `checks`) = oczekiwane dla dziś.
  await page.keyboard.press('Shift');
  await expect(karta(page)).toBeVisible();
  const oczekiwaneKarty = OCZ.coTeraz[OCZ.dzis]?.['pelny'] ?? [];
  const wiersze = karta(page).getByRole('listitem');
  await expect(wiersze).toHaveCount(oczekiwaneKarty.length);
  for (const [i, [id]] of oczekiwaneKarty.entries()) {
    await expect(wiersze.nth(i)).toContainText(PUNKTY.get(id)?.tytul ?? id);
  }

  // Postęp 17 etapów i całości.
  await otworzListy(page);
  for (const id of OCZ.etapy) {
    const p = OCZ.postepEtapow[id];
    if (!p) throw new Error(`brak ${id}`);
    const e = etap(page, id);
    await expect(e.getByRole('progressbar', { name: `Postęp etapu ${NAZWY[id]}` })).toHaveAttribute(
      'aria-valuenow',
      String(p.procent),
    );
    await expect(e.getByTestId('postep-etapu-listy')).toHaveText(opis(p));
  }
  await expect(listy(page).getByTestId('postep-calosci')).toHaveText(opis(OCZ.postepCalosci));
  await expect(
    listy(page).getByRole('progressbar', { name: 'Postęp wszystkich list' }),
  ).toHaveAttribute('aria-valuenow', String(OCZ.postepCalosci.procent));

  // „Co teraz” w panelu list = te same punkty.
  const wPanelu = listy(page).getByTestId('co-teraz').getByRole('listitem');
  await expect(wPanelu).toHaveCount(oczekiwaneKarty.length);
  for (const [i, [id]] of oczekiwaneKarty.entries()) {
    await expect(wPanelu.nth(i)).toContainText(PUNKTY.get(id)?.tytul ?? id);
  }

  // Ceny punktów (plan z modelu i pozycji własnych, wydatki ze zwrotem, podwójne liczenie).
  for (const [id, c] of Object.entries(OCZ.ceny)) {
    const miejsce = PUNKTY.get(id);
    if (!miejsce) throw new Error(`brak punktu ${id}`);
    const e = await otworzEtap(page, miejsce.etap);
    const s = await szczegoly(e, id);
    await expect(s.getByTestId('cena-wydatki'), id).toHaveAttribute('data-gr', String(c.wydatkiGr));
    if (c.planGr !== null) {
      await expect(s.getByTestId('cena-planowana'), id).toHaveAttribute(
        'data-gr',
        String(c.planGr),
      );
    }
    await expect(s.getByTestId('ostrzezenie-podwojne'), id).toHaveCount(c.podwojne ? 1 : 0);
  }

  // Budżet w panelu „Kosztorys”: plan i wydatki każdego etapu (z etapem list `finanse`).
  const budzet = page.getByTestId('budzet-wydatki');
  await budzet.scrollIntoViewIfNeeded();
  for (const b of OCZ.budzet.etapy) {
    const w = budzet.locator(`[data-testid="wiersz-budzetu"][data-etap="${b.etap}"]`);
    await expect(w, b.etap).toHaveCount(1);
    await expect(w.locator('td[data-gr]').nth(1), b.etap).toHaveAttribute(
      'data-gr',
      String(b.wydatkiGr),
    );
    if (b.planGr !== null) {
      await expect(w.locator('td[data-gr]').nth(0), b.etap).toHaveAttribute(
        'data-gr',
        String(b.planGr),
      );
    }
  }

  // Zapis pliku schematu 18: ten sam projekt; wyłączenie i włączenie funkcji nie zmienia ani bajta.
  const zapis = await zapiszPlik(page);
  expect(JSON.parse(zapis.toString('utf8'))).toEqual(JSON.parse(TEKST_WZORCA));
  const okno = await otworzUstawienia(page);
  await przelacznik(okno, 'Listy kontrolne').click();
  await przelacznik(okno, 'Kosztorys i wydatki').click();
  await page.keyboard.press('Escape');
  await expect(listy(page)).toHaveCount(0);
  await expect(page.getByTestId('budzet-wydatki')).toHaveCount(0);
  expect((await zapiszPlik(page)).equals(zapis)).toBe(true);
  const okno2 = await otworzUstawienia(page);
  await przelacznik(okno2, 'Listy kontrolne').click();
  await przelacznik(okno2, 'Kosztorys i wydatki').click();
  await page.keyboard.press('Escape');
  await otworzListy(page);
  await expect(listy(page).getByTestId('postep-calosci')).toHaveText(opis(OCZ.postepCalosci));
  expect((await zapiszPlik(page)).equals(zapis)).toBe(true);

  // Cofnij: odhaczenie jednego punktu zmienia postęp całości, „Cofnij” przywraca plik z wzorca.
  const e = await otworzEtap(page, 'wykonczenie');
  const wolny = e.locator('[data-testid="punkt-listy"]').filter({
    has: page.locator('input[type="checkbox"]:not(:checked):not([aria-disabled="true"])'),
  });
  await wolny.first().getByRole('checkbox').first().check();
  await expect(listy(page).getByTestId('postep-calosci')).not.toHaveText(opis(OCZ.postepCalosci));
  await cofnij(page).click();
  await expect(listy(page).getByTestId('postep-calosci')).toHaveText(opis(OCZ.postepCalosci));
  expect(JSON.parse((await zapiszPlik(page)).toString('utf8'))).toEqual(JSON.parse(TEKST_WZORCA));
  expect(bledy).toEqual([]);
  expect(obce).toEqual([]);
});

/* ================================================================================================
 * 3. Offline po instalacji service workera
 * ============================================================================================== */

test('offline po instalacji service workera: listy (dane 17 etapów) są w precache, wyniki jak online', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const obce = nasluchuj(page, baseURL);
  await start(page, { wzorzec: true, sw: true });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');

  // Dane list NIE były jeszcze pobrane (panel nie był otwarty) — offline muszą pochodzić z cache.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.keyboard.press('Shift');
  await expect(karta(page)).toBeVisible();
  await otworzListy(page);
  for (const id of OCZ.etapy) {
    await expect(etap(page, id).getByTestId('postep-etapu-listy')).toHaveText(
      opis(OCZ.postepEtapow[id] ?? { zrobione: -1, obowiazujace: -1, procent: -1 }),
    );
  }
  await expect(listy(page).getByTestId('postep-calosci')).toHaveText(opis(OCZ.postepCalosci));
  const e = await otworzEtap(page, 'po-budowie');
  await expect(e.getByTestId('punkt-listy').first()).toBeVisible();
  // PDF listy offline (leniwy `listyPdf` i czcionki z cache).
  const eksport = page.getByTestId('eksport-list');
  await eksport.scrollIntoViewIfNeeded();
  await eksport.getByLabel('Zakres wydruku').selectOption('stan-zero');
  const pobranie = page.waitForEvent('download');
  await eksport.getByRole('button', { name: 'Pobierz PDF' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Pobierz plik' })
    .click({ timeout: 3000 })
    .catch(() => undefined);
  const pdf = readFileSync((await (await pobranie).path()) ?? '');
  expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  await context.setOffline(false);
  expect(obce).toEqual([]);
});

/* ================================================================================================
 * 4. Budżet JS startowego
 * ============================================================================================== */

test('budżet: JS startowy (build produkcyjny, suma z index.html) ≤ 487 088 B, pomiar sieci ≤ 490 000 B', async ({
  browser,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const kontekst = await browser.newContext(testInfo.project.use);
  const page = await kontekst.newPage();
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const siec = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => /\.js(\?|$)/.test(e.name))
      .reduce((s, e) => s + (e as PerformanceResourceTiming).decodedBodySize, 0),
  );
  await kontekst.close();
  expect(siec, `JS startowy, pomiar sieci: ${siec} B`).toBeGreaterThan(0);
  expect(siec, `JS startowy, pomiar sieci: ${siec} B`).toBeLessThanOrEqual(490_000);

  // Suma plików z `dist/index.html` w buildzie PRODUKCYJNYM (bez haków testowych — jak w etapach 18–23).
  const wyjscie = mkdtempSync(
    join(tmpdir(), `planer-start-e21-${ladnaNazwa(testInfo.project.name)}-`),
  );
  execSync(`npx vite build --outDir ${wyjscie} --emptyOutDir`, { stdio: 'pipe' });
  const html = readFileSync(join(wyjscie, 'index.html'), 'utf8');
  const pliki = new Set(
    [...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1] as string),
  );
  let suma = 0;
  for (const f of pliki) suma += statSync(join(wyjscie, f)).size;
  rmSync(wyjscie, { recursive: true, force: true });
  await testInfo.attach('budzet-etapu21.json', {
    body: JSON.stringify({ siecB: siec, indexHtmlB: suma, plikow: pliki.size }, null, 2),
    contentType: 'application/json',
  });
  expect(pliki.size).toBeGreaterThan(10);
  expect(suma, `JS startowy (build produkcyjny, suma z index.html): ${suma} B`).toBeLessThanOrEqual(
    487_088,
  );
});
