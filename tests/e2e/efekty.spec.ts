import { expect, test, type Page } from '@playwright/test';

// E9-03a: łańcuch efektów (GTAO, bloom, SMAA/FXAA, AgX) — `?efekty=1` wymusza go także na
// renderze programowym; `?efekty=0` go wyłącza. Sprawdzamy, że moduł się doczytuje, scena
// dalej rysuje klatki i nie ma błędów strony ani błędów konsoli z rysowania.

type Okno = { __scena?: { klatki: unknown[] } };

async function otworz3D(page: Page, adres: string) {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') bledy.push(m.text());
  });
  await page.goto(adres);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => (window as never as Okno).__scena?.klatki.length, null, {
    timeout: 20_000,
  });
  return bledy;
}

const wczytanoLancuch = (page: Page) =>
  page.evaluate(() =>
    performance.getEntriesByType('resource').some((e) => /\/lancuch-[^/]*\.js(\?|$)/.test(e.name)),
  );

test('?efekty=1: moduł łańcucha się doczytuje, scena rysuje kolejne klatki bez błędów', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const bledy = await otworz3D(page, '/?efekty=1');
  await expect.poll(() => wczytanoLancuch(page), { timeout: 30_000 }).toBe(true);
  const przed = await page.evaluate(() => (window as never as Okno).__scena?.klatki.length ?? 0);
  // Ruch kamery (rysowanie na żądanie) wymusza kolejną klatkę przez łańcuch.
  await page.getByRole('button', { name: 'Dopasuj widok' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as never as Okno).__scena?.klatki.length ?? 0), {
      timeout: 30_000,
    })
    .toBeGreaterThan(przed);
  expect(bledy).toEqual([]);
});

test('?efekty=0: łańcuch nie jest doczytywany', async ({ page }) => {
  const bledy = await otworz3D(page, '/?efekty=0');
  expect(await wczytanoLancuch(page)).toBe(false);
  expect(bledy).toEqual([]);
});

// E9-03d: SSR (odbicia w szybach i metalu) i SSGI (światło odbite) tylko na poziomie Ultra (ADR-038).
// Poziom wybieramy przełącznikiem jakości — ręczny wybór znosi ograniczenie renderowania programowego
// (w Auto na SwiftShader łańcucha nie ma). Oba efekty są bez akumulacji między klatkami (SSGI z
// odszumianiem przestrzennym), więc po jednym ruchu kamery powstaje kilka klatek, nie ich pętla.

type HakiOdbic = {
  klatki: { numer: number }[];
  jakosc: { tryb: 'auto' | 0 | 1 | 2 | 3 | 4; poziom: number };
};
const hakOdbic = <T>(page: Page, f: (h: HakiOdbic) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;
const numerKlatkiOdbic = (page: Page) => hakOdbic(page, (h) => h.klatki.at(-1)?.numer ?? 0);

const wczytanoOdbicia = (page: Page) =>
  page.evaluate(() =>
    performance.getEntriesByType('resource').some((e) => /\/odbicia-[^/]*\.js(\?|$)/.test(e.name)),
  );
const znaczniki = (page: Page) =>
  page.evaluate(() =>
    ['scena3d:efekty-ssr', 'scena3d:efekty-ssgi'].map(
      (n) => performance.getEntriesByName(n).length,
    ),
  );

/** Czeka, aż scena przestanie rysować klatki (rysowanie na żądanie): numer nie rośnie przez ~2 s. */
async function sceneSpokojnaOdbic(page: Page) {
  let poprzedni = -1;
  let stale = 0;
  for (let i = 0; i < 240 && stale < 4; i++) {
    await page.waitForTimeout(500);
    const numer = await numerKlatkiOdbic(page);
    stale = numer === poprzedni ? stale + 1 : 0;
    poprzedni = numer;
  }
  expect(stale, 'scena nie uspokoiła się (pętla klatek?)').toBeGreaterThanOrEqual(4);
}

test('Ultra: SSR i SSGI doczytują się osobnym kawałkiem, scena rysuje, a jeden ruch kamery daje ograniczoną liczbę klatek', async ({
  page,
  isMobile,
}) => {
  test.setTimeout(240_000);
  const bledy = await otworz3D(page, '/');
  // Auto na renderowaniu programowym (e2e) i na telefonie: bez łańcucha, więc bez SSR i SSGI.
  expect(await wczytanoOdbicia(page)).toBe(false);

  const przyciskJakosci = page.getByRole('button', { name: /^Jakość:/ });
  const lista = page.getByRole('listbox', { name: 'Jakość widoku 3D' });
  const dotknij = (cel: ReturnType<Page['locator']>) => (isMobile ? cel.tap() : cel.click());
  await dotknij(przyciskJakosci);
  await expect(lista).toBeVisible();
  await dotknij(lista.getByRole('option', { name: 'Ultra' }));
  await expect(lista).toBeHidden();
  expect(await hakOdbic(page, (h) => h.jakosc)).toEqual({ tryb: 0, poziom: 0 });

  // Moduł SSR / SSGI (osobny kawałek, nie część łańcucha poziomu 1) i oba efekty faktycznie wbudowane.
  await expect.poll(() => wczytanoOdbicia(page), { timeout: 60_000 }).toBe(true);
  await expect.poll(() => znaczniki(page), { timeout: 60_000 }).toEqual([1, 1]);
  await sceneSpokojnaOdbic(page);

  // Jeden ruch kamery (kółko myszy nad sceną): kilka klatek (tłumienie sterowania), potem spokój.
  const przed = await numerKlatkiOdbic(page);
  const pudlo = await page.getByTestId('scena-3d').boundingBox();
  if (!pudlo) throw new Error('brak sceny 3D');
  await page.mouse.move(pudlo.x + pudlo.width / 2, pudlo.y + pudlo.height / 2);
  await page.mouse.wheel(0, -400);
  await expect.poll(() => numerKlatkiOdbic(page), { timeout: 60_000 }).toBeGreaterThan(przed);
  await sceneSpokojnaOdbic(page);
  const poRuchu = (await numerKlatkiOdbic(page)) - przed;
  expect(poRuchu).toBeGreaterThan(0);
  expect(poRuchu, 'klatki po jednym ruchu kamery').toBeLessThanOrEqual(12);
  expect(bledy).toEqual([]);
});
