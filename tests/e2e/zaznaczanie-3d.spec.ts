import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E3-06 (ADR-026) — kryterium „zaznaczenie obiektu w 3D zaznacza go w 2D i odwrotnie”,
 * zaznaczanie w 3D (klik, Shift, puste miejsce, przeciągnięcie orbity, spacer), rozdzielacz
 * widoków i zapamiętanie widoku oraz podziału. Wzorzec: dom + garaż + budynek gospodarczy
 * z `dom-garaz-i-budynek-gospodarczy` oraz dwa drzewa dodane w teście (zieleń to instancje).
 */

interface Klatka {
  numer: number;
  czas: number;
  zaznaczone: string[];
}

const DOM = 'dom-1';
const GARAZ = 'garaz-1';
const DRZEWO = 'drzewo-1';
const DRZEWO_2 = 'drzewo-2';

function projekt(): string {
  const p = JSON.parse(
    readFileSync(
      new URL('../wzorcowe/dom-garaz-i-budynek-gospodarczy.planer.json', import.meta.url),
      'utf8',
    ),
  ) as { objects: unknown[] };
  p.objects.push(
    {
      id: DRZEWO,
      type: 'tree',
      pos: [16000, 22000],
      rot: 0,
      size: [4000, 4000],
      kind: 'deciduous',
      height: 6000,
    },
    {
      id: DRZEWO_2,
      type: 'tree',
      pos: [21000, 22000],
      rot: 0,
      size: [4000, 4000],
      kind: 'conifer',
      height: 7000,
    },
  );
  return JSON.stringify(p);
}

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const rzutObiekt = (page: Page, id: string) =>
  page.locator(`[data-testid="obiekt"][data-id="${id}"]`);
const panelObiektu = (page: Page) => page.getByTestId('panel-obiektu');
const rozdzielacz = (page: Page) => page.getByTestId('rozdzielacz');
const jestDesktop = (nazwa: string) => nazwa === 'desktop';

async function czekajNaScene(page: Page) {
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
}

async function otworz(page: Page, widok: '3D' | '2D + 3D' | null) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'zaznaczanie-3d.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(projekt()),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  if (widok) {
    await przycisk(page, widok).click();
    await expect(page.getByTestId('scena-3d')).toBeVisible();
    await czekajNaScene(page);
    await stabilnaKamera(page);
  }
}

/** Dopasowanie widoku po wczytaniu pliku może jeszcze ruszać kamerą — czekamy na bezruch. */
async function stabilnaKamera(page: Page) {
  let poprzednia = '';
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    const teraz = await page.evaluate(() =>
      JSON.stringify((window as never as { __scena: { kamera: unknown } }).__scena.kamera),
    );
    if (teraz === poprzednia) return;
    poprzednia = teraz;
  }
  throw new Error('kamera się nie ustabilizowała');
}

async function punkt(page: Page, id: string, dy = 0): Promise<[number, number]> {
  const p = await page.evaluate(
    (i) =>
      (
        window as never as { __scena: { punktEkranu(id: string): [number, number] | null } }
      ).__scena.punktEkranu(i),
    id,
  );
  expect(p, `punkt ekranu ${id}`).not.toBeNull();
  const [x, y] = p as [number, number];
  return [x, y + dy];
}

/** Klik w obiekt 3D (górna ściana prostopadłościanu, przesunięta o `dy` px w głąb bryły). */
async function kliknij3D(page: Page, id: string, opcje: { shift?: boolean; dy?: number } = {}) {
  const [x, y] = await punkt(page, id, opcje.dy ?? 12);
  if (opcje.shift) await page.keyboard.down('Shift');
  await page.mouse.click(x, y);
  if (opcje.shift) await page.keyboard.up('Shift');
}

const zaznaczone3D = (page: Page) =>
  page.evaluate(() => {
    const k = (window as never as { __scena: { klatki: Klatka[] } }).__scena.klatki;
    return (k[k.length - 1] as Klatka).zaznaczone;
  });

async function oczekujZaznaczenia3D(page: Page, ids: string[]) {
  await expect.poll(() => zaznaczone3D(page)).toEqual([...ids].sort());
}

async function pustyPunkt(page: Page): Promise<[number, number]> {
  const r = await page.getByTestId('scena-3d').boundingBox();
  if (!r) throw new Error('brak płótna');
  return [r.x + 6, r.y + 6];
}

test.describe('zaznaczanie 3D ↔ 2D', () => {
  test('klik w dom w 3D zaznacza go w 2D, w panelu i w następnej klatce sceny', async ({
    page,
  }, info) => {
    await otworz(page, jestDesktop(info.project.name) ? '2D + 3D' : '3D');
    await expect(panelObiektu(page)).toHaveCount(0);
    await kliknij3D(page, DOM);
    await expect(panelObiektu(page)).toHaveAttribute('data-obiekt-id', DOM);
    await oczekujZaznaczenia3D(page, [DOM]);
    if (!jestDesktop(info.project.name)) await przycisk(page, '2D').click();
    await expect(rzutObiekt(page, DOM)).toHaveAttribute('data-zaznaczony', 'true');
    await expect(page.locator('[data-testid="obiekt"][data-zaznaczony]')).toHaveCount(1);
  });

  test('zaznaczenie w 2D (lista) jest w pierwszej klatce sceny po kliknięciu', async ({
    page,
  }, info) => {
    await otworz(page, jestDesktop(info.project.name) ? '2D + 3D' : '3D');
    // Kliknięcie i znacznik klatki w jednym zadaniu przeglądarki (procedura „ta sama klatka”).
    const wynik = await page.evaluate(async (id) => {
      const guzik = [...document.querySelectorAll('button')].find((b) =>
        b.textContent?.includes(`„${id}”`),
      );
      if (!guzik) throw new Error('brak pozycji listy');
      guzik.click();
      const znacznik = await new Promise<number>((r) => requestAnimationFrame(r));
      const sc = () => (window as never as { __scena: { klatki: Klatka[] } }).__scena;
      for (let i = 0; i < 60; i++) {
        const k = sc().klatki.find((x) => x.czas >= znacznik);
        if (k) return k.zaznaczone;
        await new Promise<number>((r) => requestAnimationFrame(r));
      }
      return null;
    }, GARAZ);
    expect(wynik, 'brak klatki po zaznaczeniu').toEqual([GARAZ]);
    await expect(panelObiektu(page)).toHaveAttribute('data-obiekt-id', GARAZ);
  });

  test('drzewo (instancja): klik w 3D zaznacza właśnie to drzewo, nie sąsiednie', async ({
    page,
  }, info) => {
    await otworz(page, jestDesktop(info.project.name) ? '2D + 3D' : '3D');
    await kliknij3D(page, DRZEWO);
    await expect(panelObiektu(page)).toHaveAttribute('data-obiekt-id', DRZEWO);
    await oczekujZaznaczenia3D(page, [DRZEWO]);
    if (!jestDesktop(info.project.name)) await przycisk(page, '2D').click();
    await expect(rzutObiekt(page, DRZEWO)).toHaveAttribute('data-zaznaczony', 'true');
    await expect(rzutObiekt(page, DRZEWO_2)).not.toHaveAttribute('data-zaznaczony', /.*/);
  });

  test('Shift w 3D dokłada obiekt, kolejny Shift go zdejmuje', async ({ page }) => {
    await otworz(page, '3D');
    await kliknij3D(page, DOM);
    await oczekujZaznaczenia3D(page, [DOM]);
    await kliknij3D(page, GARAZ, { shift: true });
    await oczekujZaznaczenia3D(page, [DOM, GARAZ]);
    await expect(page.getByTestId('liczba-zaznaczonych')).toContainText('2');
    await kliknij3D(page, DOM, { shift: true });
    await oczekujZaznaczenia3D(page, [GARAZ]);
  });

  test('klik w puste miejsce odznacza, z Shiftem nie zmienia zaznaczenia', async ({ page }) => {
    await otworz(page, '3D');
    await kliknij3D(page, DOM);
    await oczekujZaznaczenia3D(page, [DOM]);
    const [x, y] = await pustyPunkt(page);
    await page.keyboard.down('Shift');
    await page.mouse.click(x, y);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    expect(await zaznaczone3D(page)).toEqual([DOM]);
    await page.mouse.click(x, y);
    await oczekujZaznaczenia3D(page, []);
    await expect(panelObiektu(page)).toHaveCount(0);
  });

  test('przeciągnięcie orbity nie zaznacza obiektu ani nie odznacza', async ({ page }) => {
    // Dwa przeciągnięcia + kliknięcie na renderze programowym trwają ~22 s na spokojnej maszynie;
    // 30 s domyślnego limitu nie wystarcza pod obciążeniem pełnego przebiegu (asercje bez zmian).
    test.setTimeout(60_000);
    await otworz(page, '3D');
    const [x, y] = await punkt(page, DOM, 12);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 5, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect(await zaznaczone3D(page)).toEqual([]);
    await expect(panelObiektu(page)).toHaveCount(0);
    // Z zaznaczeniem: przeciągnięcie po pustym miejscu go nie zdejmuje.
    await kliknij3D(page, GARAZ);
    await oczekujZaznaczenia3D(page, [GARAZ]);
    const [px, py] = await pustyPunkt(page);
    await page.mouse.move(px, py);
    await page.mouse.down();
    await page.mouse.move(px + 60, py + 20, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect(await zaznaczone3D(page)).toEqual([GARAZ]);
  });

  test('w spacerze klik nie zmienia zaznaczenia', async ({ page }) => {
    await otworz(page, '3D');
    await kliknij3D(page, DRZEWO);
    await oczekujZaznaczenia3D(page, [DRZEWO]);
    await przycisk(page, 'Spacer').click();
    await expect(page.getByTestId('scena-3d-status')).toContainText('Spacer:');
    const r = await page.getByTestId('scena-3d').boundingBox();
    if (!r) throw new Error('brak płótna');
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.click(r.x + 6, r.y + 6);
    await page.waitForTimeout(300);
    expect(await zaznaczone3D(page)).toEqual([DRZEWO]);
  });
});

test.describe('rozdzielacz i zapamiętanie widoku', () => {
  test('rozdzielacz: mysz, klawiatura i dwuklik zmieniają aria-valuenow w granicach 20…80', async ({
    page,
  }, info) => {
    await otworz(page, null);
    if (!jestDesktop(info.project.name)) {
      await expect(przycisk(page, '2D + 3D')).toHaveCount(0);
      await expect(rozdzielacz(page)).toHaveCount(0);
      return;
    }
    await przycisk(page, '2D + 3D').click();
    const r = rozdzielacz(page);
    await expect(r).toHaveAttribute('role', 'separator');
    await expect(r).toHaveAttribute('aria-valuenow', '50');
    await expect(r).toHaveAttribute('aria-valuemin', '20');
    await expect(r).toHaveAttribute('aria-valuemax', '80');

    await r.focus();
    await page.keyboard.press('ArrowRight');
    await expect(r).toHaveAttribute('aria-valuenow', '55');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(r).toHaveAttribute('aria-valuenow', '45');
    await page.keyboard.press('End');
    await expect(r).toHaveAttribute('aria-valuenow', '80');
    await page.keyboard.press('ArrowRight');
    await expect(r).toHaveAttribute('aria-valuenow', '80');
    await page.keyboard.press('Home');
    await expect(r).toHaveAttribute('aria-valuenow', '20');
    await page.keyboard.press('ArrowLeft');
    await expect(r).toHaveAttribute('aria-valuenow', '20');
    await page.keyboard.press('Enter');
    await expect(r).toHaveAttribute('aria-valuenow', '50');

    // Mysz: przeciągnięcie daleko w prawo i w lewo przycina do granic.
    const ramka = await r.boundingBox();
    if (!ramka) throw new Error('brak rozdzielacza');
    const y = ramka.y + ramka.height / 2;
    const x0 = ramka.x + ramka.width / 2;
    await page.mouse.move(x0, y);
    await page.mouse.down();
    await page.mouse.move(x0 + 2000 > 1270 ? 1270 : x0 + 2000, y, { steps: 6 });
    await page.mouse.up();
    await expect(r).toHaveAttribute('aria-valuenow', '80');
    const ramka2 = await r.boundingBox();
    if (!ramka2) throw new Error('brak rozdzielacza');
    await page.mouse.move(ramka2.x + ramka2.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(2, y, { steps: 6 });
    await page.mouse.up();
    await expect(r).toHaveAttribute('aria-valuenow', '20');
    // Pozycja pośrednia: wartość między granicami, a rzut jest węższy od sceny.
    const ramka3 = await r.boundingBox();
    if (!ramka3) throw new Error('brak rozdzielacza');
    await page.mouse.move(ramka3.x + ramka3.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(640, y, { steps: 6 });
    await page.mouse.up();
    const wartosc = Number(await r.getAttribute('aria-valuenow'));
    expect(wartosc).toBeGreaterThan(20);
    expect(wartosc).toBeLessThan(80);
    await r.dblclick();
    await expect(r).toHaveAttribute('aria-valuenow', '50');
  });

  test('widok i podział przeżywają przeładowanie', async ({ page }, info) => {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    const widok = jestDesktop(info.project.name) ? '2D + 3D' : '3D';
    await przycisk(page, widok).click();
    await expect(przycisk(page, widok)).toHaveAttribute('aria-pressed', 'true');
    if (jestDesktop(info.project.name)) {
      await rozdzielacz(page).focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await expect(rozdzielacz(page)).toHaveAttribute('aria-valuenow', '60');
      expect(await page.evaluate(() => localStorage.getItem('planer-dzialki:podzial'))).toBe('60');
    }
    expect(await page.evaluate(() => localStorage.getItem('planer-dzialki:widok'))).toBe(
      widok === '3D' ? '3d' : '2d+3d',
    );
    await page.reload();
    await expect(przycisk(page, widok)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('scena-3d')).toBeVisible();
    if (jestDesktop(info.project.name))
      await expect(rozdzielacz(page)).toHaveAttribute('aria-valuenow', '60');
  });

  test('uszkodzone wartości w localStorage dają widok 2D i podział 50 bez błędu', async ({
    page,
  }, info) => {
    const bledy: string[] = [];
    page.on('pageerror', (e) => bledy.push(e.message));
    await page.addInitScript(() => {
      localStorage.setItem('planer-dzialki:widok', 'hologram');
      localStorage.setItem('planer-dzialki:podzial', '999');
    });
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await expect(przycisk(page, '2D')).toHaveAttribute('aria-pressed', 'true');
    if (jestDesktop(info.project.name)) {
      await przycisk(page, '2D + 3D').click();
      await expect(rozdzielacz(page)).toHaveAttribute('aria-valuenow', '50');
    }
    expect(bledy).toEqual([]);
  });

  test('podział nienumeryczny lub ułamkowy jest odrzucany, poprawny widok zostaje', async ({
    page,
  }, info) => {
    await page.addInitScript(() => {
      localStorage.setItem('planer-dzialki:widok', '3d');
      localStorage.setItem('planer-dzialki:podzial', '55.5');
    });
    await page.goto('/');
    await expect(przycisk(page, '3D')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('scena-3d')).toBeVisible();
    if (jestDesktop(info.project.name)) {
      await przycisk(page, '2D + 3D').click();
      await expect(rozdzielacz(page)).toHaveAttribute('aria-valuenow', '50');
    }
  });
});
