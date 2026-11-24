import { expect, test, type Page } from '@playwright/test';
import {
  dotyk,
  przeciagnij,
  przesunDwomaPalcami,
  przytrzymaj,
  sesjaDotyku,
  srodekElementu,
  stuknij,
  szczypnij,
  type Punkt,
} from './dotyk';

/*
 * E20-01c (ADR-048) — gesty dotykowe na rzucie 2D (profile `telefon` i `tablet`, CDP):
 * szczypnięcie wokół środka gestu, przesuw dwoma palcami, podwójne stuknięcie w puste miejsce,
 * menu kontekstowe po przytrzymaniu, przeciągnięcie zaznaczonego domu, drugi palec anuluje
 * przeciąganie, przewijanie panelu nie rusza rzutu. Gesty widoku nie zapisują się w historii.
 */

const DOM = '[data-testid="obiekt"][data-id="dom-1"] [data-testid="obrys-obiektu"]';

const srodekDomu = (page: Page) => srodekElementu(page.locator(DOM));

async function skala(page: Page): Promise<number> {
  return Number(await page.getByTestId('rzut').getAttribute('data-skala'));
}

/** Liczba zmian w historii z panelu (rozwija go, gdy jest zwinięty). */
async function zmianWHistorii(page: Page, n: number) {
  const rozwin = page.getByRole('button', { name: 'Rozwiń panel' });
  if (await rozwin.isVisible()) await rozwin.click();
  await expect(page.getByText(`zmian w historii: ${n}`)).toBeVisible();
}

async function zaznaczDomIZwinPanel(page: Page) {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await page.getByRole('button', { name: 'Zwiń panel' }).click();
}

/** Punkt rzutu bez obiektów (lewy górny róg), do podwójnego stuknięcia. */
async function pustyPunkt(page: Page): Promise<Punkt> {
  const box = await page.getByTestId('rzut').boundingBox();
  if (!box) throw new Error('brak rzutu');
  return { x: box.x + 30, y: box.y + 30 };
}

test.beforeEach(async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== 'chromium', 'gest dotykowy przez CDP (Chromium)');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(page.getByTestId('rzut')).toHaveAttribute('data-skala', /.+/);
  // Moduł gestów doczytuje się po starcie — dajemy mu chwilę.
  await page.waitForTimeout(500);
});

test('szczypnięcie ×2: skala ×2 ± 2 %, punkt środka gestu nieruchomy (≤ 2 px)', async ({
  page,
}) => {
  const cdp = await sesjaDotyku(page);
  const s0 = await skala(page);
  const dom0 = await srodekDomu(page);
  const box = await page.getByTestId('rzut').boundingBox();
  if (!box) throw new Error('brak rzutu');
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await szczypnij(cdp, c, 2, { odstep: 100 });
  await expect.poll(async () => (await skala(page)) / s0).toBeGreaterThan(1.96);
  expect((await skala(page)) / s0).toBeLessThan(2.04);
  const dom1 = await srodekDomu(page);
  // Punkt pod środkiem gestu stoi: obraz domu rośnie wokół c.
  expect(Math.abs(dom1.x - (c.x + (dom0.x - c.x) * 2))).toBeLessThanOrEqual(2);
  expect(Math.abs(dom1.y - (c.y + (dom0.y - c.y) * 2))).toBeLessThanOrEqual(2);
  await zmianWHistorii(page, 0);
});

test('przesuw dwoma palcami o (120, −80) px przesuwa widok o tyle ± 2 px', async ({ page }) => {
  const cdp = await sesjaDotyku(page);
  const s0 = await skala(page);
  const dom0 = await srodekDomu(page);
  const box = await page.getByTestId('rzut').boundingBox();
  if (!box) throw new Error('brak rzutu');
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await przesunDwomaPalcami(cdp, c, { x: 120, y: -80 }, { odstep: 80 });
  await expect
    .poll(async () => Math.round((await srodekDomu(page)).x - dom0.x))
    .toBeGreaterThanOrEqual(118);
  const dom1 = await srodekDomu(page);
  expect(Math.abs(dom1.x - dom0.x - 120)).toBeLessThanOrEqual(2);
  expect(Math.abs(dom1.y - dom0.y + 80)).toBeLessThanOrEqual(2);
  expect(Math.abs((await skala(page)) / s0 - 1)).toBeLessThan(0.005);
  await zmianWHistorii(page, 0);
});

test('podwójne stuknięcie w puste miejsce przybliża ×2 ± 2 %, pojedyncze nie', async ({ page }) => {
  const cdp = await sesjaDotyku(page);
  const s0 = await skala(page);
  const p = await pustyPunkt(page);
  await stuknij(cdp, p);
  await page.waitForTimeout(500);
  expect(Math.abs((await skala(page)) / s0 - 1)).toBeLessThan(0.005);
  await stuknij(cdp, p);
  await stuknij(cdp, p);
  await expect.poll(async () => (await skala(page)) / s0).toBeGreaterThan(1.96);
  expect((await skala(page)) / s0).toBeLessThan(2.04);
  await zmianWHistorii(page, 0);
});

test('przytrzymanie na domu: menu z 3 akcjami (cele ≥ 44 px), „Powiel” = 1 operacja', async ({
  page,
}) => {
  const cdp = await sesjaDotyku(page);
  await przytrzymaj(cdp, await srodekDomu(page), 700);
  const menu = page.getByRole('menu', { name: 'Menu obiektu' });
  await expect(menu).toBeVisible();
  const pozycje = menu.getByRole('menuitem');
  await expect(pozycje).toHaveText(['Powiel', 'Usuń', 'Obróć']);
  for (const poz of await pozycje.all()) {
    const b = await poz.boundingBox();
    expect(b?.height).toBeGreaterThanOrEqual(44);
    expect(b?.width).toBeGreaterThanOrEqual(44);
  }
  await zmianWHistorii(page, 0);
  await pozycje.getByText('Powiel').click();
  await expect(menu).toBeHidden();
  await zmianWHistorii(page, 1);
});

test('stuknięcie z drżeniem 6 px na zaznaczonym domu: 0 operacji', async ({ page }) => {
  const cdp = await sesjaDotyku(page);
  await zaznaczDomIZwinPanel(page);
  const t = await srodekDomu(page);
  await przeciagnij(cdp, t, { x: t.x + 6, y: t.y }, 2);
  await zmianWHistorii(page, 0);
});

test('stuknięcie z drżeniem 6 px na niezaznaczonym domu zaznacza go', async ({ page }) => {
  const cdp = await sesjaDotyku(page);
  const dom0 = await srodekDomu(page);
  await przeciagnij(cdp, dom0, { x: dom0.x + 6, y: dom0.y }, 2);
  await expect(page.locator('[data-testid="obiekt"][data-id="dom-1"]')).toHaveAttribute(
    'data-zaznaczony',
    'true',
  );
  const dom1 = await srodekDomu(page);
  expect(Math.abs(dom1.x - dom0.x)).toBeLessThanOrEqual(1);
});

for (const krawedz of ['prawej', 'dolnej'] as const) {
  test(`menu przytrzymaniem przy ${krawedz} krawędzi mieści się w rzucie, fokus na pozycji`, async ({
    page,
  }) => {
    const cdp = await sesjaDotyku(page);
    const box = await page.getByTestId('rzut').boundingBox();
    if (!box) throw new Error('brak rzutu');
    // Przesuwa widok tak, by środek domu był tuż przy wybranej krawędzi rzutu (środek drugiej osi).
    const dom = await srodekDomu(page);
    const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const dx = krawedz === 'prawej' ? box.x + box.width - 20 - dom.x : c.x - dom.x;
    const dy = krawedz === 'dolnej' ? box.y + box.height - 20 - dom.y : c.y - dom.y;
    await przesunDwomaPalcami(cdp, c, { x: dx, y: dy }, { odstep: 40 });
    await expect
      .poll(async () => Math.abs((await srodekDomu(page)).x - dom.x - dx))
      .toBeLessThan(4);
    await przytrzymaj(cdp, await srodekDomu(page), 700);
    const menu = page.getByRole('menu', { name: 'Menu obiektu' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    const m = await menu.boundingBox();
    expect(m).not.toBeNull();
    expect((m?.x ?? 0) + (m?.width ?? 0)).toBeLessThanOrEqual(box.x + box.width + 0.5);
    expect((m?.y ?? 0) + (m?.height ?? 0)).toBeLessThanOrEqual(box.y + box.height + 0.5);
    expect(m?.x ?? 0).toBeGreaterThanOrEqual(box.x - 0.5);
    expect(m?.y ?? 0).toBeGreaterThanOrEqual(box.y - 0.5);
  });
}

test('przytrzymanie krócej niż 500 ms nie otwiera menu', async ({ page }) => {
  const cdp = await sesjaDotyku(page);
  await przytrzymaj(cdp, await srodekDomu(page), 300);
  await expect(page.getByRole('menu', { name: 'Menu obiektu' })).toHaveCount(0);
});

test('przeciągnięcie zaznaczonego domu = 1 operacja, przesunięcie zgodne ze skalą', async ({
  page,
}) => {
  const cdp = await sesjaDotyku(page);
  await zaznaczDomIZwinPanel(page);
  const s = await skala(page);
  const przed = await srodekDomu(page);
  await przeciagnij(cdp, przed, { x: przed.x + 60, y: przed.y + 30 }, 10);
  await zmianWHistorii(page, 1);
  await page.getByRole('button', { name: 'Zwiń panel' }).click();
  const po = await srodekDomu(page);
  // Różnica ≤ krok przyciągania (5 cm) i promień przyciągania do krawędzi (8 px).
  const tol = 50 * s + 8;
  expect(Math.abs(po.x - przed.x - 60)).toBeLessThanOrEqual(tol);
  expect(Math.abs(po.y - przed.y - 30)).toBeLessThanOrEqual(tol);
  // Przesunięcie w całych mm: przeliczenie px → mm ze skali, z dokładnością do kroku przyciągania.
  const dxMm = (po.x - przed.x) / s;
  expect(Math.abs(dxMm - 60 / s)).toBeLessThanOrEqual(50 + 8 / s);
});

test('drugi palec w trakcie przeciągania domu: 0 operacji, szczypanie widoku', async ({ page }) => {
  const cdp = await sesjaDotyku(page);
  await zaznaczDomIZwinPanel(page);
  const s0 = await skala(page);
  const t = await srodekDomu(page);
  await dotyk(cdp, 'touchStart', [t]);
  await dotyk(cdp, 'touchMove', [{ x: t.x + 20, y: t.y }]);
  const a = { x: t.x + 20, y: t.y };
  const b = { x: t.x + 20, y: t.y + 60 };
  await dotyk(cdp, 'touchStart', [a, b]);
  for (let i = 1; i <= 5; i++) {
    await dotyk(cdp, 'touchMove', [a, { x: b.x, y: b.y + i * 12 }]);
  }
  await dotyk(cdp, 'touchEnd', []);
  await zmianWHistorii(page, 0);
  expect(await skala(page)).toBeGreaterThan(s0 * 1.2);
});

test('przewijanie panelu palcem poza rzutem nie przesuwa rzutu', async ({ page }) => {
  const cdp = await sesjaDotyku(page);
  const s0 = await skala(page);
  const dom0 = await srodekDomu(page);
  const panel = await srodekElementu(page.getByTestId('panel'));
  await przeciagnij(cdp, panel, { x: panel.x, y: panel.y - 60 }, 8);
  await page.waitForTimeout(200);
  const dom1 = await srodekDomu(page);
  expect(await skala(page)).toBe(s0);
  expect(Math.abs(dom1.x - dom0.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(dom1.y - dom0.y)).toBeLessThanOrEqual(1);
  await zmianWHistorii(page, 0);
});

test('uchwyt obrotu łapie dotyk 20 px od środka (cel ≥ 44 px) przy kilku skalach', async ({
  page,
}) => {
  const cdp = await sesjaDotyku(page);
  await zaznaczDomIZwinPanel(page);
  const uchwyt = page.getByTestId('uchwyt-obrotu');
  await expect(uchwyt).toBeVisible();
  const rzut = await page.getByTestId('rzut').boundingBox();
  if (!rzut) throw new Error('brak rzutu');
  for (const n of [1, 2]) {
    const c = await srodekElementu(uchwyt);
    // 20 px od środka narysowanego kółka (promień 7 px) — poza nim, ale w celu 44 px.
    await przeciagnij(cdp, { x: c.x + 20, y: c.y }, { x: c.x + 20, y: c.y + 50 }, 10);
    await zmianWHistorii(page, n);
    await page.getByRole('button', { name: 'Zwiń panel' }).click();
    if (n === 1) {
      await szczypnij(cdp, { x: rzut.x + rzut.width / 2, y: rzut.y + rzut.height / 2 }, 0.5, {
        odstep: 100,
      });
      await expect(uchwyt).toBeVisible();
    }
  }
});

test.describe('GESTY_ROZSZERZONE = false (zachowanie sprzed zadania)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      (
        window as unknown as { __PLANER_GESTY_ROZSZERZONE__: boolean }
      ).__PLANER_GESTY_ROZSZERZONE__ = false;
    });
    await page.reload();
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.waitForTimeout(500);
  });

  test('przytrzymanie nie otwiera menu, podwójne stuknięcie nie przybliża', async ({ page }) => {
    const cdp = await sesjaDotyku(page);
    await przytrzymaj(cdp, await srodekDomu(page), 700);
    await expect(page.getByRole('menu', { name: 'Menu obiektu' })).toHaveCount(0);
    const s0 = await skala(page);
    const p = await pustyPunkt(page);
    await stuknij(cdp, p);
    await stuknij(cdp, p);
    await page.waitForTimeout(300);
    expect(await skala(page)).toBe(s0);
  });

  test('uchwyt obrotu łapie tylko w promieniu 12 px', async ({ page }) => {
    const cdp = await sesjaDotyku(page);
    await zaznaczDomIZwinPanel(page);
    const c = await srodekElementu(page.getByTestId('uchwyt-obrotu'));
    await przeciagnij(cdp, { x: c.x + 20, y: c.y }, { x: c.x + 20, y: c.y + 50 }, 10);
    await zmianWHistorii(page, 0);
  });
});
