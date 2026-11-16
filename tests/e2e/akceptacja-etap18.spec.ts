import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  expect,
  test,
  type BrowserContext,
  type Download,
  type Locator,
  type Page,
} from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { tekstPdf } from './tekstPdf';

/*
 * E18-04 — test akceptacyjny etapu 18 (część bez backendu), desktop + telefon, na wzorcu
 * `ceny-dom-pietrowy` (`kosztorys-dom-pietrowy` z E17-06 + 5 sklepów z dostawą, 120 notowań w 3 regionach,
 * 10 norm wpisanych, 8 pozycji „kupione”, 6 cen „Użyj w kosztorysie”; cennik i warianty FIKCYJNE
 * wstrzyknięte jak w akceptacja-etap17, materiały PRAWDZIWE z `dane/ceny`, przedmiar liczy aplikacja).
 * „Dziś” = 2027-09-15 (zegar zamrożony). Oczekiwane z niezależnych skryptów `tests/wzorcowe/*-licz.py`.
 *  1. Od zera: sklep → notowania → historia → „Użyj w kosztorysie” → Cofnij.
 *  2. Pełny wzorzec: historia, aktualne, lista zakupów, porównanie, 3 koszyki, kupione, „Użyj w kosztorysie”,
 *     CSV (bajt w bajt)/PDF, zapis pliku schematu 17 bez zmian, Cofnij.
 *  3. Zapis bazy → wczytanie w innym projekcie → ponowne wczytanie → Cofnij.
 *  4. Offline po instalacji service workera. 5. Wyłącznik. 6. JS startowy ≤ 487 271 B.
 * We wszystkich testach nasłuch `page.context().on('request')`: żadnego żądania poza naszą domeną.
 */

const NAZWA = 'ceny-dom-pietrowy';
const BAZOWY = 'kosztorys-dom-pietrowy';
const bajty = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url));
const wzor = (n: string) => bajty(n).toString('utf8');
const json = <T>(n: string) => JSON.parse(wzor(n)) as T;

interface Sklep {
  id: string;
  name: string;
}
interface Notowanie {
  id: string;
  target: { kind: string; id: string };
  shopId: string;
  amount: number;
}
interface Plik {
  schemaVersion: number;
  objects: unknown[];
  construction?: unknown;
  costs: {
    shops: Sklep[];
    quotes: Notowanie[];
    prices: Record<string, { quoteId?: string; amount: number }>;
    purchases: Record<string, unknown>;
  };
}
interface Cena {
  sklepId: string;
  notowanieId: string;
  nieaktualne: boolean;
  bruttoGr: number | null;
}
interface Scenariusz {
  nazwa: string;
  dzien: string;
  lista: { materialId: string; ilosc: number | null; kupione: boolean }[];
  porownanie: { materialId: string; ceny: Cena[]; najtanszy: string | null }[];
  koszyki: Record<
    'jeden-sklep' | 'najtaniej' | 'reczny',
    {
      koszyki: { sklepId: string; suma: string | null; pozycje: string[] }[];
      sumaDoKupienia: string | null;
    }
  >;
}
interface Sumy {
  nettoGr: number;
  vatGr: number;
  bruttoGr: number;
}

const WZORZEC = json<Plik>(`${NAZWA}.planer.json`);
const TEKST_WZORCA = wzor(`${NAZWA}.planer.json`);
const TEKST_BAZOWEGO = wzor(`${BAZOWY}.planer.json`);
const CENNIK: unknown = json(`${BAZOWY}.ceny-fikcyjne.json`);
const WARIANTY: unknown = json(`${BAZOWY}.warianty-fikcyjne.json`);
const KOSZT = json<{
  dzis: string;
  przedmiar: { zalozenia: Record<string, number> };
  kosztorys: {
    pozycje: ({ klucz: string; etap: string } & Sumy)[];
    razem: Sumy;
  };
  csv: { kosztorys: string };
}>(`${NAZWA}.oczekiwane.json`);
const CENY = json<{
  historia: Record<string, string[]>;
  aktualne: Record<string, { sklepId: string; notowanieId: string; nieaktualne: boolean }[]>;
}>(`${NAZWA}.ceny-oczekiwane.json`);
const SCENARIUSZE = json<{ scenariusze: Scenariusz[] }>(
  `${NAZWA}.zakupy-oczekiwane.json`,
).scenariusze;
const SWIEZE = (() => {
  const s = SCENARIUSZE.find((x) => x.nazwa === 'swieze');
  if (!s) throw new Error('Brak scenariusza swieze');
  return s;
})();
const MATERIALY = new Map(
  json<{ materialy: { id: string; nazwa: string }[] }>(
    '../../dane/ceny/materialy.json',
  ).materialy.map((m) => [m.id, m.nazwa] as const),
);
const DZIS = KOSZT.dzis;
const ZALOZENIA = {
  id: 'zalozenia-testowe',
  wersja: '0.1.0',
  zweryfikowane: false,
  uwaga: 'Założenia testowe.',
  ...KOSZT.przedmiar.zalozenia,
};
const nazwaMaterialu = (id: string) => {
  const n = MATERIALY.get(id);
  if (!n) throw new Error(`Brak materiału ${id}`);
  return n;
};
const nazwaSklepu = (id: string) => {
  const s = WZORZEC.costs.shops.find((x) => x.id === id);
  if (!s) throw new Error(`Brak sklepu ${id}`);
  return s.name;
};

const panel = (page: Page) => page.getByTestId('kosztorys');
const sekcja = (page: Page) => page.getByTestId('ceny-sklepy');
const notowania = (page: Page) => sekcja(page).getByTestId('notowania-pozycji');
const lista = (page: Page) => page.getByTestId('lista-zakupow');
const plikCen = (page: Page) => page.getByTestId('plik-cen');
const pozycja = (page: Page, id: string) =>
  lista(page).locator(`[data-testid="pozycja-zakupu"][data-material="${id}"]`);
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ });
const gr = async (l: Locator, atrybut = 'data-gr') => Number(await l.getAttribute(atrybut));

/** Nasłuch wszystkich żądań kontekstu (także nowych kart i service workera): obce = poza naszą domeną. */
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

async function start(page: Page, plik: string, opcje: { wylacz?: boolean } = {}) {
  await page.clock.setFixedTime(new Date(`${DZIS}T12:00:00`));
  await page.addInitScript(
    (d) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_KOSZTORYS__ = d.podmiana;
      if (d.wylacz) w.__PLANER_CENY_WLACZONE__ = false;
    },
    {
      podmiana: { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
      wylacz: opcje.wylacz,
    },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytajPlik(page, `${NAZWA}.planer.json`, plik);
}

async function wczytajPlik(page: Page, nazwa: string, tresc: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: nazwa,
    mimeType: 'application/json',
    buffer: Buffer.from(tresc),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

/** „Zapisz plik” z potwierdzeniem RODO (plik ma wykonawców, wydatki, sklepy i notowania). */
async function zapiszPlik(page: Page): Promise<{ tekst: string; dane: Plik }> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toBeVisible();
  await okno.getByRole('button', { name: 'Zapisz plik' }).click();
  const tekst = readFileSync((await (await pobieranie).path()) ?? '').toString('utf8');
  return { tekst, dane: JSON.parse(tekst) as Plik };
}

async function pobierz(page: Page, przycisk: string): Promise<{ nazwa: string; bajty: Buffer }> {
  const czeka = page.waitForEvent('download');
  await page.getByRole('button', { name: przycisk, exact: true }).click();
  const d: Download = await czeka;
  return { nazwa: d.suggestedFilename(), bajty: readFileSync((await d.path()) ?? '') };
}

async function otworzEtap(page: Page, etap: string) {
  const przycisk = panel(page).getByTestId(`etap-kosztorysu-${etap}`).getByRole('button').first();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
}
const wierszKosztorysu = (page: Page, klucz: string) =>
  panel(page).locator(`[data-testid="wiersz-kosztorysu"][data-klucz="${klucz}"]`);

async function wybierzCel(page: Page, cel: string) {
  const wybor = notowania(page).getByRole('combobox', { name: 'Pozycja lub materiał' });
  await expect(wybor).toBeVisible();
  await wybor.selectOption(cel);
}
const tryb = (page: Page, nazwa: RegExp) => lista(page).getByRole('radio', { name: nazwa }).check();

/** Stan koszyków wyświetlony w panelu (sumy w gr jako tekst — BigInt). */
const koszykiPanelu = (page: Page) =>
  lista(page).evaluate((el) => ({
    koszyki: [...el.querySelectorAll('[data-testid="koszyk"]')].map((k) => ({
      sklepId: k.getAttribute('data-sklep') ?? '',
      suma: k.querySelector('[data-testid="suma-koszyka"]')?.getAttribute('data-gr') ?? '',
      pozycje: k.querySelector('[data-testid="pozycje-koszyka"]')?.getAttribute('data-gr') ?? '',
    })),
    sumaDoKupienia:
      el.querySelector('[data-testid="suma-do-kupienia"] [data-gr]')?.getAttribute('data-gr') ??
      null,
  }));

async function oczekujSumKosztorysu(page: Page, s: Sumy, opis: string) {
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

async function sprawdzTryb(page: Page, t: 'jeden-sklep' | 'najtaniej' | 'reczny', nazwa: RegExp) {
  await tryb(page, nazwa);
  const o = SWIEZE.koszyki[t];
  await expect
    .poll(async () => (await koszykiPanelu(page)).koszyki.map((k) => [k.sklepId, k.suma]), {
      message: `koszyki: ${t}`,
    })
    .toEqual(o.koszyki.map((k) => [k.sklepId, k.suma ?? '']));
  expect((await koszykiPanelu(page)).sumaDoKupienia).toBe(o.sumaDoKupienia);
}

test('od zera: sklep → notowania → historia → „Użyj w kosztorysie” → Cofnij; żadnych żądań poza naszą domeną', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const obce = nasluchuj(page, baseURL);
  await start(page, TEKST_BAZOWEGO);
  await expect(panel(page).getByTestId('suma-brutto')).toBeVisible();
  await expect(sekcja(page).getByRole('heading', { name: 'Ceny i sklepy' })).toBeVisible();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(0);

  // 1. Sklep z kosztem dostawy.
  const nazwa = sekcja(page).getByLabel('Nazwa sklepu');
  await nazwa.focus();
  await nazwa.fill('Sklep testowy');
  const dostawa = sekcja(page).getByLabel('Koszt dostawy (zł, puste — brak)');
  await dostawa.focus();
  await dostawa.fill('20');
  await sekcja(page).getByRole('button', { name: 'Dodaj sklep' }).click();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(1);
  await expect(sekcja(page).getByTestId('sklep')).toContainText('Sklep testowy');

  // 2. Dwa notowania pozycji cennika → historia (wykres i tabela) i aktualna cena.
  await wybierzCel(page, 'price-item:fundament-komplet');
  const forma = notowania(page).getByRole('form', { name: /^Nowe notowanie/ });
  for (const [kwota, data] of [
    ['1200', '2027-08-01'],
    ['1300', '2027-09-10'],
  ] as const) {
    const pole = forma.getByLabel(/^Kwota notowania/);
    await pole.focus();
    await pole.fill(kwota);
    await forma.getByLabel(/^Data notowania/).fill(data);
    await forma.getByRole('button', { name: 'Dodaj notowanie' }).click();
    await expect(pole).toHaveValue('');
  }
  await expect(notowania(page).getByTestId('punkt-wykresu')).toHaveCount(2);
  await expect(notowania(page).getByTestId('wiersz-historii')).toHaveCount(2);
  const aktualne = notowania(page).getByTestId('notowanie-aktualne');
  await expect(aktualne).toHaveCount(1);
  await expect(aktualne.locator('[data-gr="130000"]')).toBeVisible();
  await expect(aktualne.getByTestId('plakietka-nieaktualna')).toHaveCount(0);

  // 3. „Użyj w kosztorysie”: cena pozycji (oba wiersze z tym cennikiem) = cena z notowania, plakietka ze sklepem.
  const wiersz = panel(page).locator(
    '[data-testid="wiersz-kosztorysu"][data-klucz$="|fundament-komplet"]',
  );
  for (const przycisk of await panel(page)
    .getByRole('list', { name: 'Etapy kosztorysu' })
    .locator('> li')
    .getByRole('button')
    .all()) {
    if ((await przycisk.getAttribute('aria-expanded')) === 'false') await przycisk.click();
  }
  const sumaPrzed = await gr(panel(page).getByTestId('suma-brutto'));
  const cenaPrzed = await gr(wiersz.first().getByTestId('cena-jednostkowa'));
  await notowania(page)
    .getByRole('button', { name: /^Użyj w kosztorysie: Sklep testowy/ })
    .click();
  await expect(wiersz.first().getByTestId('cena-jednostkowa')).toHaveAttribute('data-gr', '130000');
  await expect(wiersz.first().getByTestId('plakietka-ceny')).toContainText('Sklep testowy');
  expect(await gr(panel(page).getByTestId('suma-brutto'))).not.toBe(sumaPrzed);
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');

  // 4. Cofnij: jedna operacja przywraca poprzednią cenę i sumę.
  await cofnij(page).click();
  await expect(wiersz.first().getByTestId('cena-jednostkowa')).toHaveAttribute(
    'data-gr',
    String(cenaPrzed),
  );
  expect(await gr(panel(page).getByTestId('suma-brutto'))).toBe(sumaPrzed);
  expect(obce).toEqual([]);
});

test('pełny wzorzec: historia, aktualne, lista, porównanie, 3 koszyki, kupione, „Użyj w kosztorysie”, CSV/PDF, zapis pliku schematu 17, Cofnij', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const obce = nasluchuj(page, baseURL);
  await start(page, TEKST_WZORCA);
  await expect(lista(page).getByRole('heading', { name: 'Lista zakupów' })).toBeVisible();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(5);

  // Historia: wykres i tabela mają tyle punktów, ile notowań (≥ 5 dla pozycji z głęboką historią).
  const glebokie = Object.entries(CENY.historia).filter(([, h]) => h.length >= 8);
  expect(glebokie.length).toBeGreaterThanOrEqual(3);
  for (const [klucz, ids] of glebokie.slice(0, 3)) {
    await wybierzCel(page, klucz);
    await expect(notowania(page).getByTestId('punkt-wykresu'), klucz).toHaveCount(ids.length);
    await expect(notowania(page).getByTestId('wiersz-historii'), klucz).toHaveCount(ids.length);
    // Aktualne notowania per sklep = skrypt (kwota, plakietka „może być nieaktualna”).
    const oczekiwane = CENY.aktualne[klucz] ?? [];
    await expect(notowania(page).getByTestId('notowanie-aktualne'), klucz).toHaveCount(
      oczekiwane.length,
    );
    for (const a of oczekiwane) {
      const n = WZORZEC.costs.quotes.find((x) => x.id === a.notowanieId);
      const w = notowania(page).locator(
        `[data-testid="notowanie-aktualne"][data-sklep="${a.sklepId}"]`,
      );
      await expect(
        w.locator(`[data-gr="${n?.amount ?? -1}"]`),
        `${klucz} ${a.sklepId}`,
      ).toHaveCount(1);
      await expect(w.getByTestId('plakietka-nieaktualna'), `${klucz} ${a.sklepId}`).toHaveCount(
        a.nieaktualne ? 1 : 0,
      );
    }
  }

  // Lista zakupów: ilości (normy wpisane, ilości wpisane, „do uzupełnienia”), kupione, ceny w sklepach.
  await expect(pozycja(page, 'beton-fundamentowy')).toBeVisible();
  const widok = await lista(page).evaluate((el) =>
    [...el.querySelectorAll('[data-testid="pozycja-zakupu"]')].map((p) => ({
      materialId: p.getAttribute('data-material') ?? '',
      kupione: p.getAttribute('data-kupione') === 'tak',
      ilosc: p.querySelector('[data-testid="ilosc-zakupu"]')?.getAttribute('data-ilosc') ?? '',
      ceny: [...p.querySelectorAll('[data-testid="cena-w-sklepie"]')].map((c) => ({
        sklepId: c.getAttribute('data-sklep') ?? '',
        bruttoGr: c.querySelector('[data-gr]')?.getAttribute('data-gr') ?? '',
        najtanszy: c.getAttribute('data-najtanszy') === 'tak',
      })),
    })),
  );
  expect(widok.map((p) => [p.materialId, p.kupione, p.ilosc])).toEqual(
    SWIEZE.lista.map((l) => [l.materialId, l.kupione, l.ilosc === null ? '' : String(l.ilosc)]),
  );
  expect(SWIEZE.lista.filter((l) => l.kupione)).toHaveLength(8);
  for (const w of SWIEZE.porownanie) {
    const p = widok.find((x) => x.materialId === w.materialId);
    expect(
      p?.ceny.map((c) => [c.sklepId, c.bruttoGr, c.najtanszy]),
      w.materialId,
    ).toEqual(
      w.ceny.map((c) => [
        c.sklepId,
        c.bruttoGr === null ? '' : String(c.bruttoGr),
        c.sklepId === w.najtanszy,
      ]),
    );
  }
  await expect(lista(page).getByTestId('do-uzupelnienia').first()).toBeVisible();
  await expect(lista(page).getByRole('link')).toHaveCount(0); // sklepy bez szablonu — bez linków

  // Trzy koszyki: sumy co do grosza i suma „do kupienia”.
  await sprawdzTryb(page, 'jeden-sklep', /Wszystko w jednym sklepie/);
  await sprawdzTryb(page, 'najtaniej', /Najtaniej/);
  await sprawdzTryb(page, 'reczny', /Ręczny wybór/);

  // Kupione: pozycja z koszyka ręcznego wychodzi z „do kupienia”, jedno „Cofnij” przywraca.
  const sumaDoKupienia = lista(page).getByTestId('suma-do-kupienia').locator('[data-gr]');
  const przed = BigInt((await sumaDoKupienia.getAttribute('data-gr')) ?? '0');
  await lista(page)
    .getByLabel(`Kupione: ${nazwaMaterialu('drzwi-wewnetrzne')}`)
    .check();
  await expect(pozycja(page, 'drzwi-wewnetrzne')).toHaveAttribute('data-kupione', 'tak');
  await expect
    .poll(async () => BigInt((await sumaDoKupienia.getAttribute('data-gr')) ?? '0'))
    .toBeLessThan(przed);
  await cofnij(page).click();
  await expect(pozycja(page, 'drzwi-wewnetrzne')).toHaveAttribute('data-kupione', 'nie');
  await expect(sumaDoKupienia).toHaveAttribute('data-gr', String(przed));

  // Kosztorys po nadpisaniach: suma = skrypt; 6 cen z notowań ma plakietkę ze sklepem i cenę z notowania.
  await oczekujSumKosztorysu(page, KOSZT.kosztorys.razem, 'sumy wzorca');
  const zNotowan = Object.entries(WZORZEC.costs.prices).filter(([, c]) => c.quoteId !== undefined);
  expect(zNotowan).toHaveLength(6);
  for (const [id, c] of zNotowan) {
    const p = KOSZT.kosztorys.pozycje.find((x) => x.klucz.endsWith(`|${id}`));
    if (!p) throw new Error(`Brak wiersza ${id}`);
    await otworzEtap(page, p.etap);
    const w = wierszKosztorysu(page, p.klucz);
    await expect(w, id).toHaveAttribute('data-brutto-gr', String(p.bruttoGr));
    await expect(w.getByTestId('cena-jednostkowa'), id).toHaveAttribute(
      'data-gr',
      String(c.amount),
    );
    const sklepId = WZORZEC.costs.quotes.find((q) => q.id === c.quoteId)?.shopId ?? '';
    await expect(w.getByTestId('plakietka-ceny'), id).toContainText(nazwaSklepu(sklepId));
  }
  // „Użyj w kosztorysie” na żywo: inne notowanie zmienia sumę, Cofnij przywraca.
  await wybierzCel(page, 'price-item:schody-komplet');
  const zmieniane = notowania(page).getByTestId('notowanie-aktualne');
  const kandydat = zmieniane.filter({
    has: page.getByRole('button', { name: /^Użyj w kosztorysie/ }),
  });
  let zmieniono = false;
  for (const k of await kandydat.all()) {
    if (await k.getByRole('button', { name: /^Użyj w kosztorysie/ }).isEnabled()) {
      await k.getByRole('button', { name: /^Użyj w kosztorysie/ }).click();
      zmieniono = true;
      break;
    }
  }
  expect(zmieniono).toBe(true);
  expect(await gr(panel(page).getByTestId('suma-brutto'))).not.toBe(KOSZT.kosztorys.razem.bruttoGr);
  await cofnij(page).click();
  await oczekujSumKosztorysu(page, KOSZT.kosztorys.razem, 'po cofnięciu użycia ceny');

  // CSV = pliki wzorcowe bajt w bajt (lista w trybie „najtaniej”, porównanie, historia cen, kosztorys).
  await tryb(page, /Najtaniej/);
  const zakupy = await pobierz(page, 'Pobierz CSV: lista zakupów');
  expect(zakupy.nazwa).toMatch(new RegExp(`^zakupy-[\\w.-]+-${DZIS}\\.csv$`));
  expect(zakupy.bajty.equals(bajty(`${NAZWA}.zakupy.csv`))).toBe(true);
  const porownanie = await pobierz(page, 'Pobierz CSV: porównanie cen');
  expect(porownanie.bajty.equals(bajty(`${NAZWA}.porownanie.csv`))).toBe(true);
  const historia = await pobierz(page, 'Pobierz CSV: historia cen');
  expect(historia.bajty.equals(bajty(`${NAZWA}.notowania.csv`))).toBe(true);
  // Katalog mebli doczytuje się asynchronicznie (bez niego wiersze mebli mają uwagę) — stąd ponawianie.
  await expect(async () => {
    const k = await pobierz(page, 'Pobierz CSV: kosztorys');
    expect(k.bajty.equals(bajty(KOSZT.csv.kosztorys))).toBe(true);
  }).toPass({ timeout: 20_000 });

  // PDF listy zakupów: nagłówek %PDF-, strony, sumy koszyków „najtaniej” i zastrzeżenie w tekście.
  const pdf = await pobierz(page, 'Pobierz PDF: lista zakupów');
  expect(pdf.nazwa).toMatch(new RegExp(`^lista-zakupow-[\\w.-]+-${DZIS}\\.pdf$`));
  expect(pdf.bajty.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect((await PDFDocument.load(pdf.bajty)).getPageCount()).toBeGreaterThan(0);
  const tekstPdfu = (await tekstPdf(pdf.bajty)).replace(/\u00a0/g, ' ');
  const zl = (g: string) => {
    const w = BigInt(g);
    const zlote = (w / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${zlote},${(w % 100n).toString().padStart(2, '0')} zł`;
  };
  for (const k of SWIEZE.koszyki.najtaniej.koszyki) expect(tekstPdfu).toContain(zl(k.suma ?? '0'));
  expect(tekstPdfu).toContain('sprawdź w sklepie przed zakupem');

  // Zapis pliku (schemat 17) bez zmian: baza cen, decyzje zakupowe i ceny z notowań; ponowny odczyt = to samo.
  const zapis = await zapiszPlik(page);
  expect(zapis.dane.schemaVersion).toBe(17);
  expect(zapis.dane).toEqual(WZORZEC);
  expect(zapis.dane.costs.quotes).toHaveLength(120);
  await wczytajPlik(page, 'zapis.planer.json', zapis.tekst);
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(5);
  await sprawdzTryb(page, 'najtaniej', /Najtaniej/);
  await oczekujSumKosztorysu(page, KOSZT.kosztorys.razem, 'po ponownym wczytaniu');
  expect((await zapiszPlik(page)).dane).toEqual(WZORZEC);

  // Cofnij po wczytaniu: usunięcie sklepu (z notowaniami) i przywrócenie jedną operacją.
  const liczbaNotowan = WZORZEC.costs.quotes.filter((q) => q.shopId === 'sklep-d').length;
  await sekcja(page)
    .getByRole('button', { name: `Usuń sklep ${nazwaSklepu('sklep-d')}` })
    .click();
  await expect(page.getByRole('alertdialog')).toContainText(`To usunie ${liczbaNotowan} notowań`);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Usuń sklep' }).click();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(4);
  await cofnij(page).click();
  await expect(sekcja(page).getByTestId('sklep')).toHaveCount(5);
  expect((await zapiszPlik(page)).dane).toEqual(WZORZEC);
  expect(obce).toEqual([]);
});

test('zapis bazy z projektu A → wczytanie w innym projekcie B → te same ceny; ponowne wczytanie „dodano 0”; Cofnij; migawka', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const obce = nasluchuj(page, baseURL);
  await start(page, TEKST_WZORCA);
  await expect(lista(page).getByRole('heading', { name: 'Lista zakupów' })).toBeVisible();
  const baza = await pobierz(page, 'Zapisz bazę cen');
  expect(baza.nazwa).toMatch(new RegExp(`^zakupy-[\\w.-]+-${DZIS}\\.ceny\\.json$`));
  expect(baza.bajty.equals(bajty(`${NAZWA}.ceny.json`))).toBe(true);
  expect(baza.bajty.toString('utf8')).not.toContain('purchases');

  // Projekt B: ten sam dom z kosztorysem E17-06, bez bazy cen, w osobnym kontekście.
  const kontekst: BrowserContext = await browser.newContext(test.info().project.use);
  const b = await kontekst.newPage();
  const obceB = nasluchuj(b, baseURL);
  await start(b, TEKST_BAZOWEGO);
  await expect(plikCen(b)).toBeVisible();
  await expect(b.getByTestId('sklep')).toHaveCount(0);
  const wybierz = (tresc: string) =>
    b.getByTestId('wybor-pliku-cen').setInputFiles({
      name: 'baza.ceny.json',
      mimeType: 'application/json',
      buffer: Buffer.from(tresc),
    });
  await b.getByRole('button', { name: 'Wczytaj bazę cen' }).focus();
  await wybierz(baza.bajty.toString('utf8'));
  const okno = b.getByRole('alertdialog');
  await expect(okno).toContainText('Dodano');
  await expect(okno).toContainText('pominięto 0');
  await okno.getByRole('button', { name: 'Wczytaj', exact: true }).click();
  await expect(b.getByTestId('sklep')).toHaveCount(5);
  expect(
    (await pobierz(b, 'Pobierz CSV: historia cen')).bajty.equals(bajty(`${NAZWA}.notowania.csv`)),
  ).toBe(true);
  expect((await pobierz(b, 'Zapisz bazę cen')).bajty.equals(baza.bajty)).toBe(true);
  const [klucz, ids] = Object.entries(CENY.historia)[0] ?? ['', []];
  await wybierzCel(b, klucz);
  await expect(b.getByTestId('wiersz-historii')).toHaveCount(ids.length);

  // Ponowne wczytanie: nic do dodania, bez okna.
  await wybierz(baza.bajty.toString('utf8'));
  await expect(plikCen(b).getByTestId('stan-pliku-cen')).toContainText('Dodano 0');
  await expect(b.getByRole('alertdialog')).toHaveCount(0);

  // Jedno „Cofnij” usuwa cały import; migawka jest w Historii wersji.
  await cofnij(b).click();
  await expect(b.getByTestId('sklep')).toHaveCount(0);
  await b.getByRole('button', { name: 'Historia wersji' }).click();
  await expect(b.getByRole('region', { name: 'Historia wersji' })).toContainText(
    'Przed importem cen',
  );
  expect(obceB).toEqual([]);
  await kontekst.close();
  expect(obce).toEqual([]);
});

test('offline po instalacji service workera: lista zakupów, koszyki, historia i CSV działają bez sieci', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const obce = nasluchuj(page, baseURL);
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
  await start(page, TEKST_WZORCA);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Z siecią doczytujemy kawałki sekcji, CSV i PDF (cache service workera).
  await sprawdzTryb(page, 'najtaniej', /Najtaniej/);
  await wybierzCel(page, Object.keys(CENY.historia)[0] ?? '');
  await pobierz(page, 'Pobierz CSV: lista zakupów');
  await pobierz(page, 'Pobierz PDF: lista zakupów');
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(lista(page).getByRole('heading', { name: 'Lista zakupów' })).toBeVisible();
  await sprawdzTryb(page, 'jeden-sklep', /Wszystko w jednym sklepie/);
  await sprawdzTryb(page, 'reczny', /Ręczny wybór/);
  await sprawdzTryb(page, 'najtaniej', /Najtaniej/);
  const [klucz, ids] = Object.entries(CENY.historia)[0] ?? ['', []];
  await wybierzCel(page, klucz);
  await expect(notowania(page).getByTestId('wiersz-historii')).toHaveCount(ids.length);
  const zakupy = await pobierz(page, 'Pobierz CSV: lista zakupów');
  expect(zakupy.bajty.equals(bajty(`${NAZWA}.zakupy.csv`))).toBe(true);
  const baza = await pobierz(page, 'Zapisz bazę cen');
  expect(baza.bajty.equals(bajty(`${NAZWA}.ceny.json`))).toBe(true);
  const pdf = await pobierz(page, 'Pobierz PDF: lista zakupów');
  expect(pdf.bajty.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  await context.setOffline(false);
  expect(obce).toEqual([]);
});

test('wyłącznik CENY_WLACZONE = false: brak ceny i sklepów, listy zakupów i pliku cen; plik z bazą cen wczytuje się i zapisuje bez zmian', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const obce = nasluchuj(page, baseURL);
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await start(page, TEKST_WZORCA, { wylacz: true });
  await expect(panel(page).getByTestId('suma-brutto')).toBeVisible();
  await page.waitForTimeout(2500); // sekcje doczytują się po pierwszej interakcji albo po 2 s
  await expect(sekcja(page)).toHaveCount(0);
  await expect(lista(page)).toHaveCount(0);
  await expect(plikCen(page)).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: /^Ceny w sklepach/ })).toHaveCount(0);
  await oczekujSumKosztorysu(
    page,
    KOSZT.kosztorys.razem,
    'kosztorys z cenami z notowań liczy się bez panelu cen',
  );
  const zapis = await zapiszPlik(page);
  expect(zapis.dane).toEqual(WZORZEC);
  expect(bledy).toEqual([]);
  expect(obce).toEqual([]);
});

test('budżet: JS startowy ≤ 487 271 B (baza cen, lista zakupów, CSV i PDF poza startem)', async ({
  browser,
}, testInfo) => {
  testInfo.setTimeout(180_000);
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
  // Cel liczymy sumą plików z `dist/index.html` w buildzie PRODUKCYJNYM — jak w akceptacja-etap12
  // (build e2e ma haki testowe i jest większy o ok. 0,3 kB).
  const wyjscie = mkdtempSync(join(tmpdir(), `planer-start-e18-${testInfo.project.name}-`));
  execSync(`npx vite build --outDir ${wyjscie} --emptyOutDir`, { stdio: 'pipe' });
  const html = readFileSync(join(wyjscie, 'index.html'), 'utf8');
  const pliki = new Set(
    [...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1] as string),
  );
  let suma = 0;
  for (const f of pliki) suma += statSync(join(wyjscie, f)).size;
  rmSync(wyjscie, { recursive: true, force: true });
  expect(pliki.size).toBeGreaterThan(10);
  expect(suma, `JS startowy (build produkcyjny, suma z index.html): ${suma} B`).toBeLessThanOrEqual(
    487_271,
  );
});
