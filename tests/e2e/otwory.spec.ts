import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

const WZORZEC = readFileSync(
  new URL('../wzorcowe/wszystkie-obiekty.planer.json', import.meta.url),
  'utf8',
);

const panel = (page: Page) => page.getByTestId('panel-obiektu');

/**
 * E2-11 (ADR-020): ściany prostokąta mają numery boków 0–3 (S, E, N, W), a w panelu nazwy
 * z kierunku geograficznego. Budynki w tych testach nie są obrócone i działki mają north 0,
 * więc S/E/N/W tutaj to kierunki geograficzne.
 */
const BOK: Readonly<Record<string, number>> = { S: 0, E: 1, N: 2, W: 3 };
const NAZWA: Readonly<Record<string, string>> = {
  S: 'ściana południowa',
  E: 'ściana wschodnia',
  N: 'ściana północna',
  W: 'ściana zachodnia',
};

interface OtworPliku {
  id: string;
  kind: string;
  at: number;
  width: number;
  height?: number;
  sill?: number;
}
interface Zapisany {
  objects: { id: string; walls: { side: number; openings: OtworPliku[] }[] }[];
  history: unknown[];
}

async function zapisz(page: Page): Promise<Zapisany> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return JSON.parse(tekst) as Zapisany;
}

/** Otwory ściany zapisanego budynku (brak ściany w pliku = brak otworów). */
const otworyScianyPliku = (p: Zapisany, id: string, strona: string): OtworPliku[] =>
  p.objects.find((o) => o.id === id)?.walls.find((s) => s.side === BOK[strona])?.openings ?? [];

async function wpisz(page: Page, etykieta: string, tekst: string) {
  const pole = panel(page).getByLabel(etykieta, { exact: true });
  await pole.click();
  await pole.fill(tekst);
  await pole.press('Enter');
}

const dodaj = (page: Page, rodzaj: 'okno' | 'drzwi', strona: string) =>
  panel(page).getByRole('button', { name: `Dodaj ${rodzaj} — ${NAZWA[strona]}`, exact: true });

const flaga = (page: Page, strona: string) => page.getByTestId(`flaga-${BOK[strona]}`);
const sciana = (page: Page, strona: string) => page.getByTestId(`sciana-${BOK[strona]}`);

/** Zwija panel na telefonie (arkusz zasłania rzut); na komputerze nic nie robi. */
async function zwinPanel(page: Page) {
  const zwin = page.getByRole('button', { name: 'Zwiń panel' });
  if (await zwin.isVisible()) {
    await zwin.click();
    await expect(page.getByRole('button', { name: 'Rozwiń panel' })).toBeVisible();
  }
}

/**
 * Prostokąt elementu po ustabilizowaniu układu: zwinięcie panelu zmienia rozmiar rzutu, a widok
 * dopasowuje się dopiero w następnych klatkach (ResizeObserver). Pomiar tuż po kliknięciu
 * „Zwiń panel” bywał nieaktualny — kliknięcie trafiało wtedy poza zasięg przyciągania do ściany
 * i odznaczało dom (rzadki błąd „Okno kliknięciem”, telefon).
 */
async function ustabilizowanyProstokat(element: Locator) {
  let poprzedni = JSON.stringify(await element.boundingBox());
  for (let i = 0; i < 50; i++) {
    await element.page().waitForTimeout(100);
    const teraz = JSON.stringify(await element.boundingBox());
    if (teraz === poprzedni && teraz !== 'null') return JSON.parse(teraz) as BoundingBox;
    poprzedni = teraz;
  }
  throw new Error('układ rzutu nie ustabilizował się');
}
interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
async function rozwinPanel(page: Page) {
  const rozwin = page.getByRole('button', { name: 'Rozwiń panel' });
  if (await rozwin.isVisible()) await rozwin.click();
  await expect(panel(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panel(page)).toBeVisible();
});

test('kryterium E2-08: usunięcie ostatniego otworu ściany N zmienia flagę na „bez otworów”', async ({
  page,
}) => {
  const dom = page.locator('[data-testid="obiekt"][data-id="dom-1"]');
  await expect(panel(page).getByTestId('sciana-2')).toContainText('ściana północna');
  await expect(flaga(page, 'N')).toHaveAttribute('data-z-otworami', 'true');
  await expect(flaga(page, 'N')).toContainText('z otworami');
  await expect(flaga(page, 'S')).toHaveAttribute('data-z-otworami', 'false');
  await expect(flaga(page, 'S')).toContainText('bez otworów');
  await expect(dom.getByTestId('drzwi')).toHaveCount(1);
  expect(otworyScianyPliku(await zapisz(page), 'dom-1', 'N').map((o) => o.id)).toEqual(['drzwi-1']);

  await panel(page).getByRole('button', { name: 'Usuń drzwi-1' }).click();
  await expect(flaga(page, 'N')).toHaveAttribute('data-z-otworami', 'false');
  await expect(flaga(page, 'N')).toContainText('bez otworów');
  await expect(page.getByTestId('otwor-drzwi-1')).toHaveCount(0);
  await expect(dom.getByTestId('drzwi')).toHaveCount(0);
  expect(otworyScianyPliku(await zapisz(page), 'dom-1', 'N')).toEqual([]);

  // Cofnięcie przywraca otwór i flagę.
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(flaga(page, 'N')).toHaveAttribute('data-z-otworami', 'true');
  await expect(dom.getByTestId('drzwi')).toHaveCount(1);
  expect(otworyScianyPliku(await zapisz(page), 'dom-1', 'N')).toHaveLength(1);
});

test('dodanie okna z panelu: wartości domyślne w polach i w pliku (mm), flaga ściany S', async ({
  page,
}) => {
  await dodaj(page, 'okno', 'S').click();
  const wiersz = page.getByTestId('otwor-okno-1');
  await expect(wiersz).toBeVisible();
  await expect(wiersz.getByLabel('okno-1: od lewego narożnika (z zewnątrz)')).toHaveValue('0,00 m');
  await expect(wiersz.getByLabel('okno-1: szerokość')).toHaveValue('1,20 m');
  await expect(wiersz.getByLabel('okno-1: wysokość')).toHaveValue('1,50 m');
  await expect(wiersz.getByLabel('okno-1: parapet')).toHaveValue('0,90 m');
  await expect(wiersz.getByLabel('okno-1: rodzaj')).toHaveValue('window');
  await expect(flaga(page, 'S')).toHaveAttribute('data-z-otworami', 'true');
  await expect(
    page.locator('[data-testid="obiekt"][data-id="dom-1"]').getByTestId('okno'),
  ).toHaveCount(1);

  const plik = await zapisz(page);
  expect(otworyScianyPliku(plik, 'dom-1', 'S')).toEqual([
    {
      id: 'okno-1',
      kind: 'window',
      at: 0,
      width: 1200,
      height: 1500,
      sill: 900,
      floor: 'dom-1-parter',
    },
  ]);
  expect(plik.history).toHaveLength(1);

  // Drugie okno staje obok pierwszego.
  await dodaj(page, 'okno', 'S').click();
  await expect(
    page.getByTestId('otwor-okno-2').getByLabel('okno-2: od lewego narożnika (z zewnątrz)'),
  ).toHaveValue('1,20 m');
});

test('zmiana od narożnika, szerokości, wysokości i parapetu — każda jedną operacją, dokładne mm', async ({
  page,
}) => {
  await dodaj(page, 'okno', 'S').click();
  await wpisz(page, 'okno-1: od lewego narożnika (z zewnątrz)', '2,5');
  await wpisz(page, 'okno-1: szerokość', '1,805');
  await wpisz(page, 'okno-1: wysokość', '1,35');
  await wpisz(page, 'okno-1: parapet', '80 cm');
  const wiersz = page.getByTestId('otwor-okno-1');
  await expect(wiersz.getByLabel('okno-1: od lewego narożnika (z zewnątrz)')).toHaveValue('2,50 m');
  await expect(wiersz.getByLabel('okno-1: szerokość')).toHaveValue('1,805 m');
  await expect(wiersz.getByLabel('okno-1: parapet')).toHaveValue('0,80 m');
  const plik = await zapisz(page);
  expect(otworyScianyPliku(plik, 'dom-1', 'S')).toEqual([
    {
      id: 'okno-1',
      kind: 'window',
      at: 2500,
      width: 1805,
      height: 1350,
      sill: 800,
      floor: 'dom-1-parter',
    },
  ]);
  expect(plik.history).toHaveLength(5); // dodanie + cztery zmiany
});

test('zmiana rodzaju okno → drzwi zapisuje się w pliku', async ({ page }) => {
  await dodaj(page, 'okno', 'E').click();
  const dom = page.locator('[data-testid="obiekt"][data-id="dom-1"]');
  await expect(dom.getByTestId('okno')).toHaveCount(1);
  await panel(page).getByLabel('okno-1: rodzaj', { exact: true }).selectOption('door');
  await expect(dom.getByTestId('okno')).toHaveCount(0);
  await expect(dom.getByTestId('drzwi')).toHaveCount(2);
  const otwory = otworyScianyPliku(await zapisz(page), 'dom-1', 'E');
  expect(otwory).toHaveLength(1);
  expect(otwory[0]).toMatchObject({ id: 'okno-1', kind: 'door', at: 0, width: 1200 });
});

test('odrzucenia: poza ścianą, nachodzenie, wyższy niż ściana — komunikat przy polu, plik bez zmian', async ({
  page,
}) => {
  await dodaj(page, 'okno', 'S').click(); // 0–1,20 m, ściana 10 m × 3 m
  await dodaj(page, 'okno', 'S').click(); // 1,20–2,40 m
  const wiersz = page.getByTestId('otwor-okno-2');
  const pole = (nazwa: string) => wiersz.getByLabel(`okno-2: ${nazwa}`, { exact: true });

  await wpisz(page, 'okno-2: od lewego narożnika (z zewnątrz)', '9,5');
  await expect(pole('od lewego narożnika (z zewnątrz)')).toHaveAccessibleDescription(/poza ścianę/);

  await wpisz(page, 'okno-2: od lewego narożnika (z zewnątrz)', '0,5');
  await expect(pole('od lewego narożnika (z zewnątrz)')).toHaveAccessibleDescription(/nachodzą/);

  await wpisz(page, 'okno-2: wysokość', '2,5'); // 0,90 + 2,50 > 3,00
  await expect(pole('wysokość')).toHaveAccessibleDescription(/wyższy niż ściana/);

  const plik = await zapisz(page);
  expect(otworyScianyPliku(plik, 'dom-1', 'S').map((o) => [o.id, o.at, o.height])).toEqual([
    ['okno-1', 0, 1500],
    ['okno-2', 1200, 1500],
  ]);
  expect(plik.history).toHaveLength(2);
});

test('brak miejsca na ścianie: komunikat przy ścianie, kolejne dodawanie nic nie zmienia', async ({
  page,
}) => {
  for (let i = 1; i <= 8; i++) await dodaj(page, 'okno', 'S').click(); // 8 × 1,20 m = 9,60 m
  await expect(sciana(page, 'S').getByRole('alert')).toHaveCount(0);
  await dodaj(page, 'okno', 'S').click();
  await expect(sciana(page, 'S').getByRole('alert')).toContainText('nie ma miejsca');
  await expect(sciana(page, 'N').getByRole('alert')).toHaveCount(0);
  const plik = await zapisz(page);
  expect(otworyScianyPliku(plik, 'dom-1', 'S')).toHaveLength(8);
  expect(plik.history).toHaveLength(8);
  // Udane dodanie na innej ścianie nie zmienia komunikatu ściany S, a dodanie na S po usunięciu
  // otworu czyści go.
  await panel(page).getByRole('button', { name: 'Usuń okno-8' }).click();
  await dodaj(page, 'okno', 'S').click();
  await expect(sciana(page, 'S').getByRole('alert')).toHaveCount(0);
});

test.describe('dodawanie kliknięciem na rzucie', () => {
  /** Obrys zaznaczonego domu i położenie ściany S na ekranie (przeciwna do ściany z drzwiami N). */
  async function geometria(page: Page) {
    const dom = page.locator('[data-testid="obiekt"][data-id="dom-1"]');
    const obrys = await ustabilizowanyProstokat(dom.getByTestId('obrys-obiektu'));
    const drzwi = await ustabilizowanyProstokat(dom.getByTestId('drzwi'));
    const nDol = drzwi.y + drzwi.height / 2 > obrys.y + obrys.height / 2;
    return {
      obrys,
      skala: obrys.width / 10_000, // px na mm (dom 10 × 10 m)
      yS: nDol ? obrys.y : obrys.y + obrys.height,
      nDol,
    };
  }

  test('tryb „Okno kliknięciem”: okno wyśrodkowane w klikniętym miejscu, Esc kończy tryb', async ({
    page,
  }) => {
    const przycisk = panel(page).getByRole('button', { name: 'Okno kliknięciem' });
    await przycisk.click();
    await expect(przycisk).toHaveAttribute('aria-pressed', 'true');
    await zwinPanel(page);
    const g = await geometria(page);
    const x = g.obrys.x + g.obrys.width * 0.7;
    // Kilka pikseli od krawędzi (wewnątrz zasięgu przyciągania), od strony zewnętrznej.
    await page.mouse.click(x, g.yS + (g.nDol ? -4 : 4));

    await rozwinPanel(page);
    const wiersz = page.getByTestId('otwor-okno-1');
    await expect(wiersz).toBeVisible();
    const plik = await zapisz(page);
    const otwor = otworyScianyPliku(plik, 'dom-1', 'S')[0];
    expect(otwor).toMatchObject({ id: 'okno-1', kind: 'window', width: 1200 });
    const srodek = (otwor?.at ?? 0) + 600;
    const oczekiwany = (x - g.obrys.x) / g.skala;
    expect(Math.abs(srodek - oczekiwany)).toBeLessThanOrEqual(10 + 1.5 / g.skala);
    expect((otwor?.at ?? 1) % 10).toBe(0);
    expect(plik.history).toHaveLength(1);

    // Tryb trwa do Esc: drugie kliknięcie dodaje kolejne okno.
    await expect(przycisk).toHaveAttribute('aria-pressed', 'true');
    await zwinPanel(page);
    const g2 = await geometria(page); // po zwinięciu rzut ma inne wymiary
    await page.mouse.click(g2.obrys.x + g2.obrys.width * 0.2, g2.yS + (g2.nDol ? -4 : 4));
    await rozwinPanel(page);
    await expect(page.getByTestId('otwor-okno-2')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(przycisk).toHaveAttribute('aria-pressed', 'false');
    // Dom nadal zaznaczony (Esc zakończył tylko tryb).
    await expect(panel(page)).toBeVisible();
    await zwinPanel(page);
    const g3 = await geometria(page);
    await page.mouse.click(g3.obrys.x + g3.obrys.width * 0.45, g3.yS + (g3.nDol ? -4 : 4));
    await rozwinPanel(page);
    await expect(page.getByTestId('otwor-okno-3')).toHaveCount(0);
  });

  test('kliknięcie obok ściany nic nie dodaje', async ({ page }) => {
    const przycisk = panel(page).getByRole('button', { name: 'Drzwi kliknięciem' });
    await przycisk.click();
    await expect(przycisk).toHaveAttribute('aria-pressed', 'true');
    await zwinPanel(page);
    const g = await geometria(page);
    // Środek domu — daleko od jakiejkolwiek ściany.
    await page.mouse.click(g.obrys.x + g.obrys.width / 2, g.obrys.y + g.obrys.height / 2);
    await rozwinPanel(page);
    await expect(page.getByTestId('otwor-drzwi-2')).toHaveCount(0);
    expect((await zapisz(page)).history).toHaveLength(0);
  });

  test('kliknięcie w zajęte miejsce (drzwi na ścianie N): odrzucone z komunikatem', async ({
    page,
  }) => {
    await panel(page).getByRole('button', { name: 'Okno kliknięciem' }).click();
    await zwinPanel(page);
    const g = await geometria(page);
    const yN = g.nDol ? g.obrys.y + g.obrys.height : g.obrys.y;
    await page.mouse.click(g.obrys.x + g.obrys.width * 0.45, yN + (g.nDol ? -4 : 4));
    // Odrzucenie samo rozwija panel z komunikatem (na telefonie był zwinięty do klikania).
    await expect(page.getByRole('alert').filter({ hasText: 'już otwór' })).toBeVisible();
    expect((await zapisz(page)).history).toHaveLength(0);
  });
});

test('garaż ze wzorca: brama garażowa widoczna jako drzwi w ścianie S, flagi ścian', async ({
  page,
}) => {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wszystkie-obiekty.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="garaz-1"]').click();
  await expect(panel(page)).toBeVisible();
  await expect(
    page.locator('[data-testid="obiekt"][data-id="garaz-1"]').getByTestId('drzwi'),
  ).toHaveCount(1);
  await expect(flaga(page, 'S')).toHaveAttribute('data-z-otworami', 'true');
  await expect(flaga(page, 'N')).toHaveAttribute('data-z-otworami', 'false');
  const wiersz = page.getByTestId('otwor-brama-garazowa');
  await expect(wiersz.getByLabel('brama-garazowa: szerokość')).toHaveValue('2,50 m');
  await expect(wiersz.getByLabel('brama-garazowa: wysokość')).toHaveValue('2,125 m');
  // Garaż jest niższy (2,50 m): okno domyślne (0,90 + 1,50 = 2,40 m) się mieści, podniesiony
  // parapet (1,20 + 1,50 = 2,70 m) już nie.
  await dodaj(page, 'okno', 'N').click();
  await expect(page.getByTestId('otwor-okno-1')).toBeVisible();
  await expect(flaga(page, 'N')).toHaveAttribute('data-z-otworami', 'true');
  await wpisz(page, 'okno-1: parapet', '1,2');
  await expect(
    page.getByTestId('otwor-okno-1').getByLabel('okno-1: parapet', { exact: true }),
  ).toHaveAccessibleDescription(/wyższy niż ściana/);
  expect(otworyScianyPliku(await zapisz(page), 'garaz-1', 'N')[0]?.sill).toBe(900);
});

test('zmiana zaznaczenia kończy tryb dodawania kliknięciem', async ({ page }) => {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wszystkie-obiekty.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  const przycisk = panel(page).getByRole('button', { name: 'Okno kliknięciem' });
  await przycisk.click();
  await expect(przycisk).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="garaz-1"]').click();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panel(page).getByRole('button', { name: 'Okno kliknięciem' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

// Recenzja E2-08 (uwagi 1–2): tryby klikania wykluczają się; komunikaty nie przechodzą na inny budynek.
test('„Dodaj wymiar” i „Okno kliknięciem” nie są włączone naraz', async ({ page }) => {
  const wymiar = page.getByRole('button', { name: 'Dodaj wymiar' });
  const okno = panel(page).getByRole('button', { name: 'Okno kliknięciem' });
  await okno.click();
  await wymiar.click();
  await expect(wymiar).toHaveAttribute('aria-pressed', 'true');
  await expect(okno).toHaveAttribute('aria-pressed', 'false');
  await okno.click();
  await expect(okno).toHaveAttribute('aria-pressed', 'true');
  await expect(wymiar).toHaveAttribute('aria-pressed', 'false');
});

test('komunikat o braku miejsca znika po zmianie budynku i po udanej zmianie', async ({ page }) => {
  const dodaj = panel(page).getByRole('button', {
    name: 'Dodaj okno — ściana południowa',
    exact: true,
  });
  for (let i = 0; i < 9; i++) await dodaj.click();
  const alertS = sciana(page, 'S').getByRole('alert');
  await expect(alertS).toContainText('nie ma miejsca');
  // Udana zmiana (usunięcie okna) czyści komunikat.
  await panel(page).getByRole('button', { name: 'Usuń okno-1' }).click();
  await expect(alertS).toHaveCount(0);
  for (let i = 0; i < 2; i++) await dodaj.click();
  await expect(alertS).toContainText('nie ma miejsca');
  // Inny obiekt i powrót do domu — bez starego komunikatu.
  await page.getByRole('button', { name: 'Odznacz' }).click();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(sciana(page, 'S').getByRole('alert')).toHaveCount(0);
});
