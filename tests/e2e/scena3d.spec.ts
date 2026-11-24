import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';
test('widok 3D: scena z hakiem testowym i terenem, rzut 2D zostaje zamontowany (ukryty)', async ({
  page,
}) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('button', { name: '2D', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  const teren = await page.evaluate(
    () => (window as never as { __scena: { teren: number[][] } }).__scena.teren,
  );
  expect(teren.length).toBeGreaterThanOrEqual(3);
  expect(bledy).toEqual([]);
  // 2D ukryty, ale zamontowany
  await expect(page.getByRole('region', { name: 'Rzut 2D' })).toBeHidden();
  expect(await page.locator('section[aria-label="Rzut 2D"]').count()).toBe(1);
});

test('brak WebGL: komunikat, 2D działa', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d-komunikat')).toContainText('WebGL');
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.locator('section[aria-label="Rzut 2D"]')).toBeVisible();
});

// ---------------------------------------------------------------------------------------------
// E3-01 — kryteria „Gotowe, gdy”: ta sama klatka, scena niczego nie zapisuje, budżet, kamera.
// ---------------------------------------------------------------------------------------------

type Vec3 = [number, number, number];
interface Pudlo {
  min: Vec3;
  max: Vec3;
}
interface Klatka {
  numer: number;
  czas: number;
  obiekty: Record<string, Pudlo>;
}
interface Haki {
  klatki: Klatka[];
  teren: [number, number][];
  srodek: [number, number];
  kamera: { pozycja: Vec3; cel: Vec3 };
}
const hak = <T>(page: Page, f: (h: Haki) => T) =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

const wzorzec = (nazwa: string) =>
  readFileSync(new URL(`../wzorcowe/${nazwa}.planer.json`, import.meta.url), 'utf8');

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const panelObiektu = (page: Page) => page.getByTestId('panel-obiektu');

async function otworzPlik(page: Page, tekst: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wzorzec.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tekst),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapiszPlik(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}

const liczbaZmian = async (page: Page) =>
  (await page
    .locator('main')
    .getByText(/zmian w historii: \d+/)
    .textContent()) ?? '';

/** Zaznacza dom z listy i ustawia „Położenie x” (mm → m w polu); w widoku, w którym jest panel. */
async function ustawX(page: Page, metry: string) {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  const pole = panelObiektu(page).getByLabel('Położenie x', { exact: true });
  await pole.click();
  await pole.fill(metry);
  await pole.press('Enter');
}

/**
 * Oczekiwany prostopadłościan domu demo (dwuspadowy, kalenica wzdłuż x, rot 0, ściany 3 m, 35°,
 * okap 0,5 m) w metrach sceny (x, h, −y) — kryterium ADR-022: rzut = obrys okapu, pion od
 * min(0, okap) do `wysokoscCalkowita` (kalenica + grubość pokrycia 200 mm).
 */
function pudloDomu(pos: [number, number], size: [number, number], srodek: [number, number]): Pudlo {
  const m = (v: number) => v / 1000;
  const wysokoscScian = 3000;
  const okap = 500;
  const tangens = Math.tan((35 * Math.PI) / 180);
  const nizej = Math.min(0, wysokoscScian - okap * tangens);
  const calkowita = wysokoscScian + (size[1] / 2) * tangens + 200;
  return {
    min: [m(pos[0] - okap - srodek[0]), m(nizej), -m(pos[1] + size[1] + okap - srodek[1])],
    max: [m(pos[0] + size[0] + okap - srodek[0]), m(calkowita), -m(pos[1] - okap - srodek[1])],
  };
}

function zgodne(a: Pudlo | undefined, b: Pudlo) {
  expect(a).toBeDefined();
  for (const k of ['min', 'max'] as const)
    for (let i = 0; i < 3; i++) expect(ma(a)[k][i]).toBeCloseTo(ma(b[k][i]), 4);
}

const odleglosc = (k: { pozycja: Vec3; cel: Vec3 }) =>
  Math.hypot(...(k.pozycja.map((v, i) => v - (k.cel[i] ?? 0)) as Vec3));

async function wlacz3D(page: Page) {
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
}

test('budżet: JS startowy w 2D ≤ 520 kB, kawałek sceny dopiero po wyborze 3D', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const zasoby = () =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((e) => /\.js(\?|$)/.test(e.name))
        .map((e) => ({
          nazwa: e.name,
          rozmiar: (e as PerformanceResourceTiming).decodedBodySize,
        })),
    );
  const start = await zasoby();
  expect(start.length).toBeGreaterThan(0);
  expect(start.filter((z) => /Scena3D/.test(z.nazwa))).toEqual([]);
  // Kosztorys i ceny (ADR-042) wchodzą tylko leniwie (statyczny graf: architektura/start.test.ts).
  expect(start.filter((z) => /koszt|cennik|ceny/i.test(z.nazwa))).toEqual([]);
  const suma = start.reduce((s, z) => s + z.rozmiar, 0);
  expect(suma, `JS startowy: ${suma} B`).toBeLessThanOrEqual(520_000);

  await wlacz3D(page);
  expect((await zasoby()).some((z) => /Scena3D/.test(z.nazwa))).toBe(true);
});

test('teren: wierzchołki = granica/1000 − środek obwiedni (działka w kształcie L)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const tekst = wzorzec('dzialka-L-dom-i-garaz');
  await otworzPlik(page, tekst);
  const granica = (JSON.parse(tekst) as { site: { boundary: [number, number][] } }).site.boundary;
  await wlacz3D(page);
  const xs = granica.map((p) => p[0]);
  const ys = granica.map((p) => p[1]);
  const srodek = [
    Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
    Math.round((Math.min(...ys) + Math.max(...ys)) / 2),
  ];
  expect(await hak(page, (h) => h.srodek)).toEqual(srodek);
  const teren = await hak(page, (h) => h.teren);
  expect(teren).toHaveLength(granica.length);
  granica.forEach((p, i) => {
    expect(ma(teren[i])[0]).toBeCloseTo((p[0] - (srodek[0] ?? 0)) / 1000, 6);
    expect(ma(teren[i])[1]).toBeCloseTo((p[1] - (srodek[1] ?? 0)) / 1000, 6);
  });
});

/**
 * W jednym zadaniu przeglądarki: operacja synchroniczna (skrót klawiszowy), potem znacznik
 * requestAnimationFrame; zwraca pierwszą klatkę sceny o czasie ≥ znacznik.
 */
async function pierwszaKlatkaPoSkrocie(page: Page, skrot: 'cofnij' | 'ponow') {
  return page.evaluate(async (s) => {
    // Hak jest odtwarzany po zmianie projektu — czytamy go za każdym razem od nowa.
    const sc = () => (window as never as { __scena: { klatki: Klatka[] } }).__scena;
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'z',
        ctrlKey: true,
        shiftKey: s === 'ponow',
        bubbles: true,
        cancelable: true,
      }),
    );
    const znacznik = await new Promise<number>((r) => requestAnimationFrame(r));
    for (let i = 0; i < 60; i++) {
      const k = sc().klatki.find((x) => x.czas >= znacznik);
      if (k) return { klatka: k, znacznik };
      await new Promise<number>((r) => requestAnimationFrame(r));
    }
    return null;
  }, skrot);
}

test('ta sama klatka: cofnij i ponów w 2D są widoczne w pierwszej klatce 3D od znacznika rAF', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await ustawX(page, '6'); // dom: x = 6000 mm
  await wlacz3D(page);
  const srodek = await hak(page, (h) => h.srodek);
  const dom = (x: number) => pudloDomu([x, 12_000], [10_000, 10_000], srodek);
  await expect.poll(async () => await minXDomu(page)).toBeCloseTo(dom(6000).min[0], 4);

  const poCofnieciu = await pierwszaKlatkaPoSkrocie(page, 'cofnij');
  expect(poCofnieciu, 'brak klatki po cofnięciu').not.toBeNull();
  zgodne(ma(poCofnieciu).klatka.obiekty['dom-1'], dom(5400));
  // Nowy stan pojawia się najwyżej kilka klatek po znaczniku (R3F rysuje o ~1 klatkę później).
  expect(ma(poCofnieciu).klatka.czas - ma(poCofnieciu).znacznik).toBeLessThan(100);

  const poPonowieniu = await pierwszaKlatkaPoSkrocie(page, 'ponow');
  expect(poPonowieniu, 'brak klatki po ponowieniu').not.toBeNull();
  zgodne(ma(poPonowieniu).klatka.obiekty['dom-1'], dom(6000));
  expect(ma(poPonowieniu).klatka.czas - ma(poPonowieniu).znacznik).toBeLessThan(100);
});

test('widok 2D + 3D: zmiana w panelu daje nową klatkę z nowym położeniem', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'widok 2D + 3D z definicji nie istnieje poniżej 1024 px (telefon)');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await przycisk(page, '2D + 3D').click();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  await expect(page.locator('section[aria-label="Rzut 2D"]')).toBeVisible();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  const srodek = await hak(page, (h) => h.srodek);
  const czasPrzed = await hak(page, (h) => (h.klatki[h.klatki.length - 1] as Klatka).czas);
  await ustawX(page, '7,5');
  const oczekiwane = pudloDomu([7500, 12_000], [10_000, 10_000], srodek);
  await expect.poll(async () => await minXDomu(page)).toBeCloseTo(oczekiwane.min[0], 4);
  const ostatnia = await hak(page, (h) => h.klatki[h.klatki.length - 1] as Klatka);
  // Nowa klatka (numeracja `numer` zaczyna się od 1 po każdej zmianie projektu, więc czas).
  expect(ostatnia.czas).toBeGreaterThan(czasPrzed);
  zgodne(ostatnia.obiekty['dom-1'], oczekiwane);
});

test('widok 2D + 3D: dostępny od 1024 px, poniżej przechodzi w 3D; na telefonie go brak', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const przelacznik = przycisk(page, '2D + 3D');
  if (isMobile) {
    await expect(przelacznik).toBeHidden();
    return;
  }
  await page.setViewportSize({ width: 1023, height: 800 });
  await expect(przelacznik).toBeHidden();
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(przelacznik).toBeVisible();
  await przelacznik.click();
  await expect(przelacznik).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('section[aria-label="Rzut 2D"]')).toBeVisible();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  // Zwężenie okna: widok łączony zastępuje sam 3D.
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(przycisk(page, '3D')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('section[aria-label="Rzut 2D"]')).toBeHidden();
});

test('obrót i zoom kamery (mysz) nie zmieniają projektu', async ({ page, isMobile }) => {
  test.skip(isMobile, 'sterowanie myszą — odpowiednik dotykowy w osobnym teście (telefon)');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await ustawX(page, '6');
  const jsonPrzed = await zapiszPlik(page);
  const zmianPrzed = await liczbaZmian(page);
  await wlacz3D(page);
  const kameraPrzed = await hak(page, (h) => h.kamera);
  const pudlo = ma(await page.getByTestId('scena-3d').boundingBox());
  const cx = pudlo.x + pudlo.width / 2;
  const cy = pudlo.y + pudlo.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 40, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await hak(page, (h) => h.kamera.pozycja))[0])
    .not.toBeCloseTo(kameraPrzed.pozycja[0], 1);
  const poObrocie = await hak(page, (h) => h.kamera);
  await page.mouse.wheel(0, -400);
  await expect
    .poll(async () => odleglosc(await hak(page, (h) => h.kamera)))
    .not.toBeCloseTo(odleglosc(poObrocie), 1);
  expect(await zapiszPlik(page)).toBe(jsonPrzed);
  expect(await liczbaZmian(page)).toBe(zmianPrzed);
  await przycisk(page, '2D').click();
  expect(await liczbaZmian(page)).toBe(zmianPrzed);
});

test('obrót i zoom kamery (dotyk, CDP) nie zmieniają projektu', async ({
  page,
  isMobile,
  browserName,
}) => {
  test.skip(!isMobile || browserName !== 'chromium', 'gest dotykowy przez CDP (Chromium, telefon)');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await ustawX(page, '6');
  const jsonPrzed = await zapiszPlik(page);
  const zmianPrzed = await liczbaZmian(page);
  await wlacz3D(page);
  const cdp = await page.context().newCDPSession(page);
  const dotyk = (
    typ: 'touchStart' | 'touchMove' | 'touchEnd',
    punkty: { x: number; y: number }[],
  ) =>
    cdp.send('Input.dispatchTouchEvent', {
      type: typ,
      touchPoints: punkty.map((p, i) => ({ ...p, id: i + 1 })),
    });
  const pudlo = ma(await page.getByTestId('scena-3d').boundingBox());
  const cx = pudlo.x + pudlo.width / 2;
  const cy = pudlo.y + pudlo.height / 2;
  const kameraPrzed = await hak(page, (h) => h.kamera);

  // Obrót: jeden palec.
  await dotyk('touchStart', [{ x: cx, y: cy }]);
  for (let i = 1; i <= 8; i++) await dotyk('touchMove', [{ x: cx + i * 12, y: cy + i * 4 }]);
  await dotyk('touchEnd', []);
  await expect
    .poll(async () => (await hak(page, (h) => h.kamera.pozycja))[0])
    .not.toBeCloseTo(kameraPrzed.pozycja[0], 1);
  const poObrocie = await hak(page, (h) => h.kamera);

  // Zoom: szczypanie dwoma palcami (palce się rozsuwają).
  await dotyk('touchStart', [
    { x: cx - 20, y: cy },
    { x: cx + 20, y: cy },
  ]);
  for (let i = 1; i <= 8; i++)
    await dotyk('touchMove', [
      { x: cx - 20 - i * 10, y: cy },
      { x: cx + 20 + i * 10, y: cy },
    ]);
  await dotyk('touchEnd', []);
  await expect
    .poll(async () => odleglosc(await hak(page, (h) => h.kamera)))
    .not.toBeCloseTo(odleglosc(poObrocie), 1);

  expect(await zapiszPlik(page)).toBe(jsonPrzed);
  expect(await liczbaZmian(page)).toBe(zmianPrzed);
});

test('„Dopasuj widok” przywraca kamerę początkową po obrocie', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wlacz3D(page);
  await expect.poll(async () => odleglosc(await hak(page, (h) => h.kamera))).toBeGreaterThan(5);
  const poczatkowa = await hak(page, (h) => h.kamera);
  // Zmiana kamery bez gestów (działa tak samo na desktopie i telefonie): kółko myszy nad sceną.
  const pudlo = ma(await page.getByTestId('scena-3d').boundingBox());
  await page.mouse.move(pudlo.x + pudlo.width / 2, pudlo.y + pudlo.height / 2);
  await page.mouse.wheel(0, -500);
  await expect
    .poll(async () => odleglosc(await hak(page, (h) => h.kamera)))
    .not.toBeCloseTo(odleglosc(poczatkowa), 1);
  await page.getByRole('button', { name: 'Dopasuj widok' }).click();
  await expect
    .poll(async () => odleglosc(await hak(page, (h) => h.kamera)))
    .toBeCloseTo(odleglosc(poczatkowa), 2);
  const po = await hak(page, (h) => h.kamera);
  po.pozycja.forEach((v, i) => expect(v).toBeCloseTo(poczatkowa.pozycja[i] ?? 0, 2));
  po.cel.forEach((v, i) => expect(v).toBeCloseTo(poczatkowa.cel[i] ?? 0, 2));
});

test('wczytanie pliku dopasowuje kamerę do nowej działki', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wlacz3D(page);
  const demo = await hak(page, (h) => h.kamera);
  const pudlo = ma(await page.getByTestId('scena-3d').boundingBox());
  await page.mouse.move(pudlo.x + pudlo.width / 2, pudlo.y + pudlo.height / 2);
  await page.mouse.wheel(0, -500);
  await expect
    .poll(async () => odleglosc(await hak(page, (h) => h.kamera)))
    .not.toBeCloseTo(odleglosc(demo), 1);

  await otworzPlik(page, wzorzec('wiata-z-samochodem-podjazd-i-miejsce-postojowe'));
  // Wzorzec: kamera po wczytaniu = kamera po „Dopasuj widok” dla tej samej działki.
  await expect
    .poll(async () => odleglosc(await hak(page, (h) => h.kamera)))
    .not.toBeCloseTo(odleglosc(demo), 1);
  const poWczytaniu = await hak(page, (h) => h.kamera);
  // Cel kamery po dopasowaniu to środek działki, czyli początek układu sceny.
  poWczytaniu.cel.forEach((v) => expect(v).toBeCloseTo(0, 2));
  await page.getByRole('button', { name: 'Dopasuj widok' }).click();
  await page.waitForTimeout(300);
  const poDopasowaniu = await hak(page, (h) => h.kamera);
  expect(odleglosc(poWczytaniu)).toBeCloseTo(odleglosc(poDopasowaniu), 1);
  poWczytaniu.pozycja.forEach((v, i) => expect(v).toBeCloseTo(poDopasowaniu.pozycja[i] ?? 0, 1));
});

test('brak WebGL: 2D nadal przyjmuje edycje', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/');
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d-komunikat')).toContainText('WebGL');
  await przycisk(page, '2D').click();
  await ustawX(page, '6');
  const projekt = JSON.parse(await zapiszPlik(page)) as { projekt?: unknown; objects?: unknown[] };
  expect(JSON.stringify(projekt)).toContain('6000');
});

/** Wartość albo błąd testu (zamiast asercji `!`). */
function ma<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('brak wartości w teście');
  return v;
}

const minXDomu = (page: Page) =>
  hak(page, (h) => {
    const k = h.klatki[h.klatki.length - 1] as Klatka;
    return (k.obiekty['dom-1'] as Pudlo).min[0];
  }) as Promise<number>;

test('błąd wczytania kawałka sceny: komunikat, „Spróbuj ponownie” ładuje scenę', async ({
  page,
}) => {
  let zablokowano = false;
  await page.route(/Scena3D-.*\.js/, async (route) => {
    if (!zablokowano) {
      zablokowano = true;
      await route.abort();
    } else await route.continue();
  });
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('widok-3d-blad')).toBeVisible();
  await expect(page.locator('section[aria-label="Rzut 2D"]')).toBeAttached();
  await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  expect(zablokowano).toBe(true);
});
