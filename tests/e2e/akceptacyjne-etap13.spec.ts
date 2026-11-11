import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';

/*
 * E13-05 — test akceptacyjny etapu 13 (ADR-039), wzorzec `dom-pietrowy-pokoje-schody`: dom 10 × 8 m,
 * parter i piętro po 4 pokoje, schody L z parteru na piętro, nazwy i wykończenia części pokoi.
 * Oczekiwania z ręcznie policzonego `.oczekiwane.json`: wczytanie → przełączanie kondygnacji w 2D
 * (pokoje z metrażem, schody, otwór w stropie) → panel pokoju (nazwa, tabele metraży i przedmiaru)
 * → 3D „Pokaż do: Parter” / „Wszystkie” (hak `__scena`) → eksport PDF „wszystkie” → zapis i ponowne
 * wczytanie bez zmian. Desktop i telefon (projekty Playwright).
 */

const PLIK = readFileSync(
  new URL('../wzorcowe/dom-pietrowy-pokoje-schody.planer.json', import.meta.url),
  'utf8',
);

interface Pokoj {
  punkt: number[];
  nazwa: string;
  poleMm2: number;
  sufitMm2: number;
  scianyMm2: number;
  posadzkaMm2: number;
}
interface Kondygnacja {
  pomieszczenia: Pokoj[];
  posadzkaMm2: number;
  sufitMm2: number;
  scianyMm2: number;
}
const OCZEKIWANE = JSON.parse(
  readFileSync(
    new URL('../wzorcowe/dom-pietrowy-pokoje-schody.oczekiwane.json', import.meta.url),
    'utf8',
  ),
) as {
  kondygnacje: Record<'dom-1-parter' | 'dom-1-pietro', Kondygnacja>;
  schody: { liczbaStopni: number };
};
const PARTER = OCZEKIWANE.kondygnacje['dom-1-parter'];
const PIETRO = OCZEKIWANE.kondygnacje['dom-1-pietro'];

/** Metraż jak w interfejsie (m², 2 miejsca); przy równo wpół dopuszczamy oba zaokrąglenia. */
function m2(mm2: number): RegExp {
  const setne = mm2 / 10_000;
  const warianty = new Set([Math.floor(setne), Math.ceil(setne)]);
  const zapis = [...warianty].map(
    (c) => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`,
  );
  return new RegExp(`(${zapis.join('|')}) m²`);
}

interface Hak {
  klatki: { obiekty: Record<string, { min: number[]; max: number[] }> }[];
  kondygnacje: { pokazDo: string | null; siatki: number };
  wykonczenia: {
    wlaczone: boolean;
    pokoje: {
      kondygnacja: string;
      klucz: string;
      nazwa: string;
      kolorPodlogi: string;
      podloga: { material: string | null };
      sciana: { material: string | null };
      ostrzezenia: string[];
    }[];
  };
}
type OknoZHakiem = { __scena?: Hak };

async function wczytaj(page: Page, tresc: string) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'dom-pietrowy.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tresc),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapisz(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}

const kondygnacja = (page: Page, nazwa: string) =>
  page.getByTestId('przelacznik-kondygnacji').getByRole('button', { name: nazwa, exact: true });
const pokoje = (page: Page) => page.getByTestId('pokoj');
const obiekt2d = (page: Page, id: string) =>
  page.locator(`[data-testid="obiekt"][data-id="${id}"]`);
const przelacznik3d = (page: Page) => page.getByTestId('kondygnacje-pokaz-do');
const obiekt3d = (page: Page, id: string) =>
  page.evaluate((i) => {
    const h = (window as unknown as OknoZHakiem).__scena;
    return h?.klatki.at(-1)?.obiekty[i] ?? null;
  }, id);
const stanHaka = (page: Page) =>
  page.evaluate(() => {
    const h = (window as unknown as OknoZHakiem).__scena;
    return h ? { kondygnacje: h.kondygnacje, pokoje: h.wykonczenia.pokoje } : null;
  });

async function sprawdzPokoje2d(page: Page, oczek: Kondygnacja) {
  await expect(pokoje(page)).toHaveCount(4);
  const tytuly = pokoje(page).locator('title');
  for (const [i, p] of oczek.pomieszczenia.entries()) {
    await expect(tytuly.nth(i), `pokój ${p.nazwa}`).toContainText(p.nazwa);
    await expect(tytuly.nth(i)).toContainText(m2(p.poleMm2));
  }
}

test('dom piętrowy z pokojami i schodami: 2D → panel pokoju → 3D → PDF → zapis i wczytanie', async ({
  page,
}) => {
  await wczytaj(page, PLIK);

  // ── 2D: parter — 4 pokoje z metrażem, schody L (15 stopni), brak otworu w stropie, ściany parteru.
  await expect(page.getByTestId('przelacznik-kondygnacji')).toBeVisible();
  await expect(kondygnacja(page, 'Parter')).toHaveAttribute('aria-pressed', 'true');
  await sprawdzPokoje2d(page, PARTER);
  const schody = page.getByTestId('schody-kondygnacji');
  await expect(schody).toHaveCount(1);
  await expect(schody.getByTestId('stopien')).toHaveCount(OCZEKIWANE.schody.liczbaStopni);
  await expect(page.getByTestId('otwor-stropu')).toHaveCount(0);
  await expect(obiekt2d(page, 'sciana-p-1')).toHaveCount(1);
  await expect(obiekt2d(page, 'sciana-g-1')).toHaveCount(0);

  // ── 2D: piętro — 4 inne pokoje, otwór w stropie zamiast schodów, ściany piętra.
  await kondygnacja(page, 'Piętro').click();
  await expect(kondygnacja(page, 'Piętro')).toHaveAttribute('aria-pressed', 'true');
  await sprawdzPokoje2d(page, PIETRO);
  await expect(page.getByTestId('schody-kondygnacji')).toHaveCount(0);
  await expect(page.getByTestId('otwor-stropu')).toHaveCount(1);
  await expect(obiekt2d(page, 'sciana-g-1')).toHaveCount(1);
  await expect(obiekt2d(page, 'sciana-p-1')).toHaveCount(0);

  // ── Panel pokoju (piętro): nazwa nadana w projekcie, tabela metraży i przedmiar = oczekiwane.
  await pokoje(page).locator('xpath=self::*[@data-klucz="pokoj-g-rt"]').click();
  const panel = page.getByTestId('panel-pomieszczen');
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Nazwa pomieszczenia')).toHaveValue('Sypialnia rodziców');
  await expect(panel.getByLabel('Funkcja pomieszczenia')).toHaveValue('bedroom');
  const wiersze = panel.getByTestId('wiersz-metrazu');
  await expect(wiersze).toHaveCount(4);
  for (const [i, p] of PIETRO.pomieszczenia.entries()) {
    await expect(wiersze.nth(i)).toContainText(p.nazwa);
    await expect(wiersze.nth(i)).toContainText(m2(p.poleMm2));
  }
  // Suma metraży = suma pól pokoi; posadzka piętra jest mniejsza o otwór schodów (E14-00b, ADR-043).
  const sumaMetrazy = PIETRO.pomieszczenia.reduce((s, p) => s + p.poleMm2, 0);
  expect(sumaMetrazy).toBeGreaterThan(PIETRO.posadzkaMm2);
  await expect(panel.getByTestId('suma-metrazy')).toContainText(m2(sumaMetrazy));
  const przedmiar = panel.getByTestId('wiersz-przedmiaru');
  await expect(przedmiar).toHaveCount(4);
  for (const [i, p] of PIETRO.pomieszczenia.entries()) {
    await expect(przedmiar.nth(i)).toContainText(m2(p.scianyMm2));
  }
  await expect(panel.getByTestId('suma-przedmiaru')).toContainText(m2(PIETRO.scianyMm2));

  // ── Panel pokoju (parter): Salon z wykończeniem, sufit pomniejszony o otwór schodów.
  await kondygnacja(page, 'Parter').click();
  // Schody aktywnej kondygnacji wygrywają z domem przy kliknięciu (E13-03c): najpierw schody...
  await schody.getByTestId('stopien').first().click({ force: true });
  const panelSchodow = page.getByTestId('panel-schodow');
  await expect(panelSchodow).toBeVisible();
  await expect(panelSchodow.getByTestId('wskazowka-schodow')).toHaveAttribute('data-zgodna', 'tak');
  await expect(panelSchodow.getByTestId('wskazowka-schodow')).toContainText(
    'wskazówka ergonomiczna — nie przepis',
  );
  await expect(panelSchodow.getByTestId('ostrzezenie-schodow')).toHaveCount(0);
  // ...potem Salon klikany poza schodami i poza pasami ścian: lokalnie (4000, 5300) z zakresu
  // x 400…4950, y 3650…7600; na ekranie północ jest u góry, więc y rośnie ku górze pudła.
  const salonG = pokoje(page).locator('xpath=self::*[@data-klucz="pokoj-p-lb"]');
  const pudlo = await salonG.boundingBox();
  if (!pudlo) throw new Error('Brak Salonu na rzucie');
  await page.mouse.click(
    pudlo.x + pudlo.width * ((4000 - 400) / 4550),
    pudlo.y + pudlo.height * ((7600 - 5300) / 3950),
  );
  await expect(panel.getByLabel('Nazwa pomieszczenia')).toHaveValue('Salon');
  await expect(panel.getByLabel('Funkcja pomieszczenia')).toHaveValue('living');
  const salon = PARTER.pomieszczenia[0] as Pokoj;
  await expect(panel.getByTestId('wiersz-przedmiaru').first()).toContainText(m2(salon.scianyMm2));
  await expect(panel.getByTestId('wiersz-przedmiaru').first()).toContainText(m2(salon.sufitMm2));
  await expect(panel.getByTestId('suma-przedmiaru')).toContainText(m2(PARTER.sufitMm2));
  await expect(panel.getByTestId('suma-metrazy')).toContainText(m2(PARTER.posadzkaMm2));

  // ── 3D: „Pokaż do: Parter” ukrywa piętro (ściany działowe, dach), „Wszystkie” przywraca.
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as OknoZHakiem).__scena !== undefined);
  await expect(przelacznik3d(page)).toHaveValue('');
  // Dom z dachem nad 5,65 m, ściany działowe piętra leżą na 2,9…5,4 m.
  await expect.poll(async () => (await obiekt3d(page, 'dom-1'))?.max[1] ?? 0).toBeGreaterThan(5.65);
  const dzialowa = await obiekt3d(page, 'sciana-g-1');
  expect(dzialowa?.min[1]).toBeCloseTo(2.9, 3);
  expect(dzialowa?.max[1]).toBeCloseTo(5.4, 3);
  const pelne = (await stanHaka(page))?.kondygnacje.siatki ?? 0;
  await expect.poll(async () => (await stanHaka(page))?.pokoje.length ?? 0).toBe(8);
  const wszystkie = (await stanHaka(page))?.pokoje ?? [];
  expect(wszystkie.filter((p) => p.kondygnacja === 'dom-1-parter')).toHaveLength(4);
  expect(wszystkie.filter((p) => p.kondygnacja === 'dom-1-pietro')).toHaveLength(4);
  const salon3d = wszystkie.find((p) => p.klucz === 'pokoj-p-lb');
  expect(salon3d).toMatchObject({ nazwa: 'Salon', ostrzezenia: [] });
  expect(salon3d?.podloga.material).toBe('deska-ciemna');
  expect(wszystkie.find((p) => p.klucz === 'pokoj-p-rt')?.kolorPodlogi).toBe('#4a4e53');
  expect(wszystkie.find((p) => p.klucz === 'pokoj-g-rb')?.sciana.material).toBe(
    'plytki-scienne-biale',
  );
  expect(wszystkie.every((p) => p.ostrzezenia.length === 0)).toBe(true);

  await przelacznik3d(page).selectOption({ label: 'Parter' });
  await expect.poll(async () => (await obiekt3d(page, 'dom-1'))?.max[1] ?? 99).toBeCloseTo(2.6, 3);
  for (const id of ['sciana-g-1', 'sciana-g-2', 'sciana-g-3']) {
    await expect.poll(async () => await obiekt3d(page, id), id).toBeNull();
  }
  expect(await obiekt3d(page, 'sciana-p-1')).not.toBeNull();
  await expect.poll(async () => (await stanHaka(page))?.kondygnacje.pokazDo).toBe('dom-1-parter');
  await expect
    .poll(async () => (await stanHaka(page))?.kondygnacje.siatki ?? 99)
    .toBeLessThan(pelne);

  await przelacznik3d(page).selectOption({ label: 'Wszystkie' });
  await expect.poll(async () => (await obiekt3d(page, 'dom-1'))?.max[1] ?? 0).toBeGreaterThan(5.65);
  await expect
    .poll(async () => (await stanHaka(page))?.kondygnacje)
    .toEqual({ pokazDo: null, siatki: pelne });
  await expect.poll(async () => (await stanHaka(page))?.pokoje.length ?? 0).toBe(8);

  // ── Eksport PDF „wszystkie”: rzut działki + parter + piętro (bez raportu zgodności) = 3 strony.
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  const eksport = page.getByTestId('panel-eksportu-pdf');
  await expect(eksport).toBeVisible();
  await eksport.getByLabel('Dołącz raport zgodności').uncheck();
  await eksport.getByLabel('Rzuty kondygnacji').selectOption('wszystkie');
  const pobranie = page.waitForEvent('download');
  await eksport.getByRole('button', { name: 'Pobierz PDF' }).click();
  const pdf = await PDFDocument.load(readFileSync(await (await pobranie).path()));
  expect(pdf.getPageCount()).toBe(3);
  await eksport.getByRole('button', { name: 'Zamknij' }).click();
  await expect(eksport).toHaveCount(0);

  // ── Zapis i ponowne wczytanie: ten sam projekt, ten sam zapis, te same pokoje.
  const zapisany = JSON.parse(await zapisz(page)) as unknown;
  expect(zapisany).toEqual(JSON.parse(PLIK));
  await wczytaj(page, JSON.stringify(zapisany));
  await sprawdzPokoje2d(page, PARTER);
  await kondygnacja(page, 'Piętro').click();
  await sprawdzPokoje2d(page, PIETRO);
  await expect(page.getByTestId('otwor-stropu')).toHaveCount(1);
  expect(JSON.parse(await zapisz(page))).toEqual(zapisany);
});
