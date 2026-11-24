import { readFileSync } from 'node:fs';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E3-04 — spacer z kolizjami (ADR-024). Pozycja pieszego pochodzi z haka `__scena.spacer`
 * (mm w układzie działki, kąty w radianach). Ruch: desktop — klawisze (Shift + W), telefon —
 * joystick (dotyk przez CDP, jak w przeciaganie-dotyk.spec.ts). Czas klatek w SwiftShader jest
 * zmienny, więc testy czekają na warunek na pozycji, a nie na stały czas.
 */

type Punkt = [number, number];
interface Pieszy {
  pozycja: Punkt;
  odchylenie: number;
  pochylenie: number;
}
interface Kamera {
  pozycja: [number, number, number];
  cel: [number, number, number];
}
interface Oczekiwania {
  spacer: { start: { pozycjaMm: Punkt; odchylenieStopnie: number } };
}

const R = 250; // promień pieszego (mm)

const KATALOG = '../wzorcowe/';
const wzorzec = (nazwa: string) =>
  readFileSync(new URL(`${KATALOG}${nazwa}.planer.json`, import.meta.url), 'utf8');
const oczekiwania = (nazwa: string) =>
  (
    JSON.parse(
      readFileSync(new URL(`${KATALOG}${nazwa}.oczekiwane.json`, import.meta.url), 'utf8'),
    ) as Oczekiwania
  ).spacer;

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const panelObiektu = (page: Page) => page.getByTestId('panel-obiektu');
const pieszy = (page: Page) =>
  page.evaluate(
    () => (window as never as { __scena?: { spacer: Pieszy | null } }).__scena?.spacer ?? null,
  );
const kamera = (page: Page) =>
  page.evaluate(() => (window as never as { __scena: { kamera: Kamera } }).__scena.kamera);
const ma = <T>(w: T | null | undefined): T => {
  if (w === null || w === undefined) throw new Error('brak wartości');
  return w;
};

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

async function wlacz3D(page: Page) {
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
}

/** Pozycja kamery orbity po ustabilizowaniu (dopasowanie widoku po wczytaniu pliku). */
async function kameraStabilna(page: Page): Promise<Kamera> {
  let poprzednia = JSON.stringify(await kamera(page));
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    const teraz = JSON.stringify(await kamera(page));
    if (teraz === poprzednia) return JSON.parse(teraz) as Kamera;
    poprzednia = teraz;
  }
  throw new Error('kamera orbity się nie ustabilizowała');
}

/** Otwiera wzorzec w widoku 3D (wybrany tryb) i zwraca stan kamery orbity. */
async function otworzW3D(page: Page, nazwa: string, widok = '3D'): Promise<Kamera> {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await otworzPlik(page, wzorzec(nazwa));
  if (widok === '3D') await wlacz3D(page);
  else {
    await przycisk(page, widok).click();
    await page.waitForFunction(
      () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
    );
  }
  return kameraStabilna(page);
}

async function wejdzWSpacer(page: Page): Promise<Pieszy> {
  await przycisk(page, 'Spacer').click();
  await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
  await page.waitForFunction(() => {
    const sc = (window as never as { __scena?: { spacer: unknown } }).__scena;
    return Boolean(sc?.spacer);
  });
  return ma(await pieszy(page));
}

// --- Sterowanie: klawisze (desktop) i joystick przez CDP (telefon) -------------------------------

async function dotyk(
  cdp: CDPSession,
  typ: 'touchStart' | 'touchMove' | 'touchEnd',
  punkty: { x: number; y: number }[],
) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: typ,
    touchPoints: punkty.map((p, i) => ({ ...p, id: i + 1 })),
  });
}

async function srodekElementu(page: Page, testid: string) {
  const box = ma(await page.getByTestId(testid).boundingBox());
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

/** Rozpoczyna marsz naprzód (desktop: Shift + W, telefon: joystick wychylony do góry); zwraca stop. */
async function zacznijIsc(page: Page, isMobile: boolean): Promise<() => Promise<void>> {
  if (!isMobile) {
    await page.keyboard.down('Shift');
    await page.keyboard.down('KeyW');
    return async () => {
      await page.keyboard.up('KeyW');
      await page.keyboard.up('Shift');
    };
  }
  const cdp = await page.context().newCDPSession(page);
  const j = await srodekElementu(page, 'joystick');
  await dotyk(cdp, 'touchStart', [{ x: j.x, y: j.y }]);
  await dotyk(cdp, 'touchMove', [{ x: j.x, y: j.y - 58 }]);
  return async () => {
    await dotyk(cdp, 'touchEnd', []);
  };
}

/**
 * Idzie naprzód, aż `warunek(pozycja)` będzie prawdziwy; potem jeszcze `dodatkowoMs` (żeby
 * zobaczyć, że przeszkoda naprawdę zatrzymuje). Zwraca wszystkie próbki pozycji.
 */
async function idzAz(
  page: Page,
  isMobile: boolean,
  warunek: (p: Punkt) => boolean,
  dodatkowoMs = 0,
): Promise<Punkt[]> {
  const stop = await zacznijIsc(page, isMobile);
  const probki: Punkt[] = [];
  try {
    const koniec = Date.now() + 40_000;
    let osiagniety: number | null = null;
    while (Date.now() < koniec) {
      const p = ma(await pieszy(page)).pozycja;
      probki.push(p);
      if (osiagniety === null && warunek(p)) osiagniety = Date.now();
      if (osiagniety !== null && Date.now() - osiagniety >= dodatkowoMs) return probki;
      await page.waitForTimeout(100);
    }
    throw new Error(
      `warunek nie został spełniony, ostatnia pozycja ${JSON.stringify(probki.at(-1))}`,
    );
  } finally {
    await stop();
  }
}

async function przeciagnij(page: Page, isMobile: boolean, dx: number, dy: number) {
  const box = ma(await page.getByTestId('scena-3d').boundingBox());
  if (!isMobile) {
    const [x, y] = [box.x + box.width * 0.6, box.y + box.height * 0.5];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 10 });
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const [x, y] = [box.x + box.width * 0.75, box.y + box.height * 0.4];
  await dotyk(cdp, 'touchStart', [{ x, y }]);
  for (let i = 1; i <= 8; i++) {
    await dotyk(cdp, 'touchMove', [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }]);
  }
  await dotyk(cdp, 'touchEnd', []);
}

const liczbaZmian = async (page: Page) =>
  (await page
    .locator('main')
    .getByText(/zmian w historii: \d+/)
    .textContent()) ?? '';

test.describe.configure({ timeout: 90_000 });

test.describe('spacer (E3-04)', () => {
  test('wejście: start zgodny z oczekiwanym, oczy na 1,65 m, komunikat, sterowanie dla urządzenia', async ({
    page,
    isMobile,
  }) => {
    const nazwa = 'spacer-dom-drzwi-800-i-okno';
    await otworzW3D(page, nazwa);
    expect(await pieszy(page)).toBeNull();
    const start = await wejdzWSpacer(page);
    const oczek = oczekiwania(nazwa).start;
    expect(start.pozycja[0]).toBeCloseTo(oczek.pozycjaMm[0], 3);
    expect(start.pozycja[1]).toBeCloseTo(oczek.pozycjaMm[1], 3);
    expect((start.odchylenie * 180) / Math.PI).toBeCloseTo(oczek.odchylenieStopnie, 3);
    expect(start.pochylenie).toBe(0);
    await expect.poll(async () => (await kamera(page)).pozycja[1]).toBeCloseTo(1.65, 3);
    const k = await kamera(page);
    // Oczy w punkcie startu (metry w układzie sceny: x, wysokość, −y), patrzy do wnętrza działki.
    const srodek = await page.evaluate(
      () => (window as never as { __scena: { srodek: Punkt } }).__scena.srodek,
    );
    expect(k.pozycja[0]).toBeCloseTo((start.pozycja[0] - srodek[0]) / 1000, 3);
    expect(k.pozycja[2]).toBeCloseTo(-(start.pozycja[1] - srodek[1]) / 1000, 3);
    expect(-k.cel[2]).toBeGreaterThan(-k.pozycja[2]);
    await expect(page.getByTestId('scena-3d-status')).toContainText('Spacer:');
    await expect(page.getByTestId('scena-3d')).toHaveAttribute('role', 'application');
    // Joystick tylko na urządzeniu dotykowym.
    await expect(page.getByTestId('joystick')).toHaveCount(isMobile ? 1 : 0);
  });

  test('W prowadzi na ścianę i zatrzymuje się co najmniej 250 mm od lica', async ({
    page,
    isMobile,
  }) => {
    // Drzwi tego domu leżą w narożnym klinie (3D też ich nie ma) — ściana południowa jest pełna.
    await otworzW3D(page, 'spacer-drzwi-w-narozniku');
    const start = await wejdzWSpacer(page);
    expect(start.pozycja).toEqual([10000, 1500]);
    const probki = await idzAz(page, isMobile, (p) => p[1] > 9400, 2500);
    // Lico zewnętrzne ściany: y = 10 000 mm.
    for (const [, y] of probki) expect(y).toBeLessThanOrEqual(10000 - R + 0.01);
    const koniec = ma(probki.at(-1));
    expect(koniec[1]).toBeGreaterThan(10000 - R - 100);
    expect(koniec[0]).toBeCloseTo(10000, 0);
  });

  test('drzwi 0,8 m: pieszy wchodzi do wnętrza domu', async ({ page, isMobile }) => {
    await otworzW3D(page, 'spacer-dom-drzwi-800-i-okno');
    await wejdzWSpacer(page);
    // Wnętrze: między licami wewnętrznymi (10 400 … 19 600 mm), pas ≥ 250 mm od nich.
    const probki = await idzAz(page, isMobile, (p) => p[1] > 13000);
    const koniec = ma(probki.at(-1));
    expect(koniec[1]).toBeGreaterThan(10400 + R);
    expect(koniec[1]).toBeLessThan(19600 - R + 0.01);
    expect(koniec[0]).toBeGreaterThan(5000 + 400 + R);
    expect(koniec[0]).toBeLessThan(15000 - 400 - R);
    // Droga prowadziła przez otwór drzwi (x w świetle 9600 … 10400).
    for (const [x, y] of probki) {
      if (y > 9800 && y < 10600) {
        expect(x).toBeGreaterThanOrEqual(9600 + R - 0.01);
        expect(x).toBeLessThanOrEqual(10400 - R + 0.01);
      }
    }
  });

  test('garaż: drzwi 0,8 m w ścianie 250 mm są przechodnie', async ({ page, isMobile }) => {
    await otworzW3D(page, 'spacer-garaz-z-drzwiami');
    const start = await wejdzWSpacer(page);
    expect(start.pozycja).toEqual([9000, 1500]);
    const probki = await idzAz(page, isMobile, (p) => p[1] > 12000);
    const koniec = ma(probki.at(-1));
    // Garaż: y 10 000 … 16 000, ściana 250 mm — wnętrze od 10 250.
    expect(koniec[1]).toBeGreaterThan(10250 + R);
    expect(koniec[1]).toBeLessThan(16000 - 250 - R + 0.01);
  });

  test('zamknięta brama zatrzymuje pieszego (ogrodzenie z bramą i furtką)', async ({
    page,
    isMobile,
  }) => {
    await otworzW3D(page, 'spacer-ogrodzenie-zamknieta-brama-i-furtka');
    await wejdzWSpacer(page);
    // Ogrodzenie leży na osi y = 10 000 mm; brama 8000 … 12 000 mm jest na osi startu (x = 10 000).
    const probki = await idzAz(page, isMobile, (p) => p[1] > 9400, 2500);
    for (const [, y] of probki) expect(y).toBeLessThanOrEqual(10000 - R + 0.01);
    expect(ma(probki.at(-1))[1]).toBeGreaterThan(10000 - R - 100);
  });

  test('rozglądanie przeciąganiem obraca widok, nie przesuwa pieszego', async ({
    page,
    isMobile,
  }) => {
    await otworzW3D(page, 'spacer-dom-drzwi-800-i-okno');
    const start = await wejdzWSpacer(page);
    const kierunekPrzed = (await kamera(page)).cel;
    await przeciagnij(page, isMobile, 80, 30);
    await expect
      .poll(async () => ma(await pieszy(page)).odchylenie)
      .toBeLessThan(start.odchylenie - 0.1);
    const po = ma(await pieszy(page));
    // Ruch w prawo obraca w prawo (odchylenie maleje), w dół — patrzy w dół.
    expect(po.pochylenie).toBeLessThan(start.pochylenie - 0.05);
    expect(po.pozycja).toEqual(start.pozycja);
    await expect.poll(async () => (await kamera(page)).cel[0]).not.toBeCloseTo(kierunekPrzed[0], 2);
  });

  test('Esc i „Zakończ spacer” wracają do pozy orbity', async ({ page }) => {
    const orbita = await otworzW3D(page, 'spacer-dom-drzwi-800-i-okno');
    for (const sposob of ['esc', 'przycisk'] as const) {
      await wejdzWSpacer(page);
      await expect.poll(async () => (await kamera(page)).pozycja[1]).toBeCloseTo(1.65, 3);
      if (sposob === 'esc') await page.keyboard.press('Escape');
      else await przycisk(page, 'Zakończ spacer').click();
      await expect(przycisk(page, 'Spacer')).toBeVisible();
      expect(await pieszy(page)).toBeNull();
      await expect(page.getByTestId('scena-3d')).toHaveAttribute('role', 'region');
      const wektor = (k: Kamera) => [...k.pozycja, ...k.cel];
      await expect
        .poll(async () => {
          const teraz = wektor(await kamera(page));
          return Math.max(...teraz.map((v, i) => Math.abs(v - (wektor(orbita)[i] ?? NaN))));
        })
        .toBeLessThan(0.01);
    }
  });

  test('ukrycie widoku 3D kończy spacer', async ({ page }) => {
    await otworzW3D(page, 'spacer-dom-drzwi-800-i-okno');
    await wejdzWSpacer(page);
    await przycisk(page, '2D').click();
    await expect(page.locator('section[aria-label="Rzut 2D"]')).toBeVisible();
    await przycisk(page, '3D').click();
    await expect(page.getByTestId('scena-3d')).toBeVisible();
    await expect(przycisk(page, 'Spacer')).toBeVisible();
    await expect(przycisk(page, 'Zakończ spacer')).toHaveCount(0);
    expect(await pieszy(page)).toBeNull();
  });

  test('spacer nie zmienia projektu: plik i historia bez zmian', async ({ page, isMobile }) => {
    await otworzW3D(page, 'spacer-dom-drzwi-800-i-okno');
    const plikPrzed = await zapiszPlik(page);
    const zmianPrzed = await liczbaZmian(page);
    await wejdzWSpacer(page);
    await idzAz(page, isMobile, (p) => p[1] > 12000);
    await przeciagnij(page, isMobile, 60, 20);
    await przycisk(page, 'Zakończ spacer').click();
    expect(await zapiszPlik(page)).toBe(plikPrzed);
    expect(await liczbaZmian(page)).toBe(zmianPrzed);
    await przycisk(page, '2D').click();
    expect(await liczbaZmian(page)).toBe(zmianPrzed);
  });

  test('skróty edytora (Delete, Ctrl+Z) nie działają w trakcie spaceru; Esc nie odznacza obiektu', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await otworzPlik(page, wzorzec('spacer-dom-drzwi-800-i-okno'));
    // Jedna zmiana w historii (przesunięcie domu), dom zaznaczony.
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    const pole = panelObiektu(page).getByLabel('Położenie x', { exact: true });
    await pole.click();
    await pole.fill('6');
    await pole.press('Enter');
    await expect(page.locator('main').getByText('zmian w historii: 1')).toBeVisible();
    const plikPrzed = await zapiszPlik(page);

    await wlacz3D(page);
    await wejdzWSpacer(page);
    await page.keyboard.press('Delete');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+Shift+z');
    expect(await pieszy(page)).not.toBeNull();
    await przycisk(page, 'Zakończ spacer').click();
    await przycisk(page, '2D').click();
    await expect(page.locator('main').getByText('zmian w historii: 1')).toBeVisible();
    await expect(page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]')).toBeVisible();
    expect(await zapiszPlik(page)).toBe(plikPrzed);

    // Esc w spacerze kończy tylko spacer — dom zostaje zaznaczony.
    await wlacz3D(page);
    await wejdzWSpacer(page);
    await page.keyboard.press('Escape');
    await expect(przycisk(page, 'Spacer')).toBeVisible();
    await przycisk(page, '2D').click();
    await expect(panelObiektu(page)).toBeVisible();

    // Poza spacerem skróty działają (próba czułości testu): Ctrl+Z cofa przesunięcie.
    await page.locator('main').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+z');
    await expect(page.locator('main').getByText('zmian w historii: 0')).toBeVisible();
  });

  test('przesunięcie budynku na pieszego w trakcie spaceru wyprowadza go z przeszkody', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'widok 2D + 3D z definicji nie istnieje poniżej 1024 px (telefon)');
    await otworzW3D(page, 'spacer-dom-drzwi-800-i-okno', '2D + 3D');
    // Dom x = 6000: drzwi (10 600 … 11 400) są poza punktem startu (10 000, 1500) — ściana.
    const wstawPolozenie = async (etykieta: string, metry: string) => {
      await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
      const pole = panelObiektu(page).getByLabel(etykieta, { exact: true });
      await pole.click();
      await pole.fill(metry);
      await pole.press('Enter');
    };
    await wstawPolozenie('Położenie x', '6');
    await wejdzWSpacer(page);
    const start = ma(await pieszy(page));
    expect(start.pozycja).toEqual([10000, 1500]);
    // Ściana południowa domu (400 mm) obejmuje teraz y 1300 … 1700 — pieszy stoi w murze.
    await wstawPolozenie('Położenie y', '1,3');
    await expect.poll(async () => ma(await pieszy(page)).pozycja[1]).not.toBe(1500);
    const po = ma(await pieszy(page));
    expect(po.odchylenie).toBeCloseTo(start.odchylenie, 6);
    expect(
      po.pozycja[1] <= 1300 - R + 0.01 || po.pozycja[1] >= 1700 + R - 0.01,
      `pozycja ${JSON.stringify(po.pozycja)} nadal w murze`,
    ).toBe(true);
    expect(Math.hypot(po.pozycja[0] - 10000, po.pozycja[1] - 1500)).toBeLessThan(1500);
    // Nadal w spacerze i na wysokości oczu.
    await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
    await expect.poll(async () => (await kamera(page)).pozycja[1]).toBeCloseTo(1.65, 3);
  });
});
