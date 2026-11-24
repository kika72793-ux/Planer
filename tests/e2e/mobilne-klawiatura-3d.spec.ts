import { expect, test, type Page } from '@playwright/test';

/*
 * E23-04b — sterowanie widokiem 3D z klawiatury i przycisków (WCAG 2.1.1, 2.5.7), widoczny fokus
 * (2.4.7), zwinięte sterowanie na telefonie pionowo i podgląd w czasie przygotowania sceny.
 * Kamera przez hak `__scena` (testowy build); azymut i odległość liczone z pozycji i celu.
 */

type Trojka = [number, number, number];
interface Kamera {
  pozycja: Trojka;
  cel: Trojka;
}
const kamera = (page: Page) =>
  page.evaluate(() => (window as never as { __scena: { kamera: Kamera } }).__scena.kamera);
/** Azymut kamery względem celu w stopniach (0 — z +z, rośnie ku +x) i odległość. */
const polozenie = async (page: Page) => {
  const k = await kamera(page);
  const [dx, dy, dz] = [0, 1, 2].map((i) => (k.pozycja[i] ?? 0) - (k.cel[i] ?? 0)) as Trojka;
  return {
    azymut: (Math.atan2(dx, dz) * 180) / Math.PI,
    odleglosc: Math.hypot(dx, dy, dz),
    cel: k.cel,
    nachylenie: (Math.acos(dy / Math.hypot(dx, dy, dz)) * 180) / Math.PI,
  };
};
/** Różnica kątów w stopniach znormalizowana do (−180, 180]. */
const roznicaKata = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

async function otworz3D(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });
}

/** Na telefonie pionowo i niskiej scenie przyciski są zwinięte za „⋯ Widok”. */
async function rozwinPrzyciski(page: Page) {
  const przycisk = page.getByTestId('widok-przycisk');
  if (await przycisk.isVisible()) {
    if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  }
  await expect(page.getByTestId('widok-przybliz')).toBeVisible();
}

test.describe('sterowanie orbitą z klawiatury', () => {
  test.beforeEach(async ({ page }) => {
    await otworz3D(page);
    await page.getByTestId('scena-3d').focus();
  });

  test('strzałki obracają o stały krok (15°), odległość bez zmian', async ({ page }) => {
    const przed = await polozenie(page);
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => roznicaKata((await polozenie(page)).azymut, przed.azymut))
      .toBeCloseTo(15, 0);
    const po = await polozenie(page);
    expect(po.odleglosc).toBeCloseTo(przed.odleglosc, 3);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect
      .poll(async () => roznicaKata((await polozenie(page)).azymut, przed.azymut))
      .toBeCloseTo(-15, 0);
  });

  test('strzałki w górę i w dół zmieniają nachylenie o 15° (w granicach orbity)', async ({
    page,
  }) => {
    const przed = await polozenie(page);
    await page.keyboard.press('ArrowDown');
    await expect
      .poll(async () => (await polozenie(page)).nachylenie)
      .toBeCloseTo(przed.nachylenie + 15, 0);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect
      .poll(async () => (await polozenie(page)).nachylenie)
      .toBeCloseTo(przed.nachylenie - 15, 0);
  });

  test('+ i − zmieniają odległość (×0,8 i ×1,25), Home przywraca dopasowanie', async ({ page }) => {
    const start = await polozenie(page);
    await page.keyboard.press('+');
    await expect
      .poll(async () => (await polozenie(page)).odleglosc)
      .toBeCloseTo(start.odleglosc * 0.8, 2);
    await page.keyboard.press('-');
    await expect
      .poll(async () => (await polozenie(page)).odleglosc)
      .toBeCloseTo(start.odleglosc, 2);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Home');
    await expect
      .poll(async () => {
        const p = await polozenie(page);
        return (
          Math.abs(roznicaKata(p.azymut, start.azymut)) + Math.abs(p.odleglosc - start.odleglosc)
        );
      })
      .toBeLessThan(0.5);
  });

  test('Shift + strzałka przesuwa cel (kamera jedzie razem z nim)', async ({ page }) => {
    const przed = await kamera(page);
    await page.keyboard.press('Shift+ArrowRight');
    await expect
      .poll(async () => {
        const cel = (await kamera(page)).cel;
        return Math.hypot(cel[0] - przed.cel[0], cel[1] - przed.cel[1], cel[2] - przed.cel[2]);
      })
      .toBeGreaterThan(0.5);
    const po = await kamera(page);
    expect(po.pozycja[1]).toBeCloseTo(przed.pozycja[1], 3);
  });

  test('suwak godziny zachowuje własne strzałki (nie obraca widoku)', async ({ page }) => {
    await rozwinSlonce(page);
    const przed = await polozenie(page);
    const suwak = page.getByTestId('slonce-godzina');
    await suwak.focus();
    const godzina = await suwak.inputValue();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => suwak.inputValue()).not.toBe(godzina);
    expect((await polozenie(page)).azymut).toBeCloseTo(przed.azymut, 3);
  });

  test('komunikat dla czytnika ekranu opisuje akcję po polsku', async ({ page }) => {
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('orbita-status')).toContainText('Obrócono w prawo');
  });

  test('w spacerze sterowanie orbity jest ukryte (klawisze to ruch pieszego)', async ({ page }) => {
    await page.getByRole('button', { name: 'Spacer', exact: true }).click();
    await expect(page.getByTestId('scena-3d-status')).toContainText('Spacer:');
    await expect(page.getByTestId('orbita-status')).toHaveCount(0);
  });
});

async function rozwinSlonce(page: Page) {
  const przycisk = page.getByTestId('slonce-przycisk');
  if (await przycisk.isVisible()) await przycisk.click();
  await expect(page.getByTestId('slonce-godzina')).toBeVisible();
}

test.describe('przyciski widoku (bez przeciągania)', () => {
  test.beforeEach(async ({ page }) => {
    await otworz3D(page);
  });

  test('obrót i przybliżenie przyciskami robią to samo co klawisze, cele ≥ 44 px', async ({
    page,
  }) => {
    await rozwinPrzyciski(page);
    for (const nazwa of [
      'Obróć w lewo',
      'Obróć w prawo',
      'Przybliż',
      'Oddal',
      'Widok z góry',
      'Widok z boku',
    ]) {
      const ramka = await page.getByRole('button', { name: nazwa, exact: true }).boundingBox();
      expect(ramka, nazwa).not.toBeNull();
      expect(ramka?.width, nazwa).toBeGreaterThanOrEqual(44);
      expect(ramka?.height, nazwa).toBeGreaterThanOrEqual(44);
    }
    const przed = await polozenie(page);
    await page.getByRole('button', { name: 'Obróć w prawo', exact: true }).click();
    await expect
      .poll(async () => roznicaKata((await polozenie(page)).azymut, przed.azymut))
      .toBeCloseTo(15, 0);
    await page.getByRole('button', { name: 'Przybliż', exact: true }).click();
    await expect
      .poll(async () => (await polozenie(page)).odleglosc)
      .toBeCloseTo(przed.odleglosc * 0.8, 2);
    await page.getByRole('button', { name: 'Oddal', exact: true }).click();
    await page.getByRole('button', { name: 'Obróć w lewo', exact: true }).click();
    await expect
      .poll(async () => roznicaKata((await polozenie(page)).azymut, przed.azymut))
      .toBeCloseTo(0, 0);
    await page.getByRole('button', { name: 'Widok z góry', exact: true }).click();
    await expect.poll(async () => (await polozenie(page)).nachylenie).toBeCloseTo(2, 0);
    await page.getByRole('button', { name: 'Widok z boku', exact: true }).click();
    await expect.poll(async () => (await polozenie(page)).nachylenie).toBeCloseTo(80, 0);
  });

  test('układ: przyciski w widoku sceny, nie ucięte (także poziomo na telefonie)', async ({
    page,
  }) => {
    await rozwinPrzyciski(page);
    const okno = page.viewportSize();
    const scena = await page.getByTestId('scena-3d').boundingBox();
    expect(scena).not.toBeNull();
    for (const id of ['widok-w-lewo', 'widok-przybliz', 'widok-z-boku']) {
      const r = await page.getByTestId(id).boundingBox();
      expect(r?.x, id).toBeGreaterThanOrEqual((scena?.x ?? 0) - 0.5);
      expect((r?.x ?? 0) + (r?.width ?? 0), id).toBeLessThanOrEqual(
        (scena?.x ?? 0) + (scena?.width ?? 0) + 0.5,
      );
      expect(r?.y, id).toBeGreaterThanOrEqual(0);
      expect((r?.y ?? 0) + (r?.height ?? 0), id).toBeLessThanOrEqual((okno?.height ?? 0) + 0.5);
    }
  });
});

test.describe('telefon pionowo: zwinięte sterowanie', () => {
  test.beforeEach(async ({ page }) => {
    const okno = page.viewportSize();
    test.skip((okno?.width ?? 0) >= 640, 'tylko wąski ekran (telefon pionowo)');
    await otworz3D(page);
  });

  test('sterowanie zasłania scenę najwyżej w 25 %, „⋯ Widok” rozwija przyciski', async ({
    page,
  }) => {
    await expect(page.getByTestId('widok-przycisk')).toBeVisible();
    await expect(page.getByTestId('widok-przybliz')).toBeHidden();
    await expect(page.getByTestId('slonce-godzina')).toBeHidden();
    const scena = await page.getByTestId('scena-3d').boundingBox();
    const pole = (scena?.width ?? 1) * (scena?.height ?? 1);
    // Zasłaniają przyciski (kontener rzędu jest przezroczysty) i panel słońca (ma tło): suma prostokątów
    // to górne ograniczenie powierzchni ich sumy.
    const przyciski = await page
      .getByTestId('scena-3d-przyciski')
      .locator('> *')
      .evaluateAll((els) =>
        els.map((e) => {
          const r = e.getBoundingClientRect();
          return r.width * r.height;
        }),
      );
    let suma = przyciski.reduce((a, b) => a + b, 0);
    for (const id of ['widok-przycisk', 'slonce-panel']) {
      const r = await page.getByTestId(id).boundingBox();
      if (r) suma += r.width * r.height;
    }
    expect(suma / pole).toBeLessThanOrEqual(0.25);
    await page.getByTestId('widok-przycisk').click();
    await expect(page.getByTestId('widok-przybliz')).toBeVisible();
    await expect(page.getByTestId('widok-przycisk')).toHaveAttribute('aria-expanded', 'true');
  });

  test('etykieta „Godzina” nie nachodzi na suwak', async ({ page }) => {
    await rozwinSlonce(page);
    const etykieta = await page.getByTestId('slonce-godzina-wartosc').boundingBox();
    const suwak = await page.getByTestId('slonce-godzina').boundingBox();
    expect(etykieta).not.toBeNull();
    expect(suwak).not.toBeNull();
    const naklada =
      (etykieta?.x ?? 0) < (suwak?.x ?? 0) + (suwak?.width ?? 0) &&
      (suwak?.x ?? 0) < (etykieta?.x ?? 0) + (etykieta?.width ?? 0) &&
      (etykieta?.y ?? 0) < (suwak?.y ?? 0) + (suwak?.height ?? 0) &&
      (suwak?.y ?? 0) < (etykieta?.y ?? 0) + (etykieta?.height ?? 0);
    expect(naklada).toBe(false);
  });
});

test('widok 2D + 3D: etykieta „Godzina” nie nachodzi na suwak', async ({ page, isMobile }) => {
  test.skip(isMobile, 'widok 2D + 3D nie istnieje poniżej 1024 px');
  await page.goto('/');
  await page.getByRole('button', { name: '2D + 3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await rozwinSlonce(page);
  const etykieta = await page.getByTestId('slonce-godzina-wartosc').boundingBox();
  const suwak = await page.getByTestId('slonce-godzina').boundingBox();
  const naklada =
    (etykieta?.x ?? 0) < (suwak?.x ?? 0) + (suwak?.width ?? 0) &&
    (suwak?.x ?? 0) < (etykieta?.x ?? 0) + (etykieta?.width ?? 0) &&
    (etykieta?.y ?? 0) < (suwak?.y ?? 0) + (suwak?.height ?? 0) &&
    (suwak?.y ?? 0) < (etykieta?.y ?? 0) + (etykieta?.height ?? 0);
  expect(naklada).toBe(false);
});

test.describe('widoczny fokus', () => {
  test('kontener sceny ma obrys po Tab (orbita) i w spacerze z klawiatury', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'fokus z klawiatury — profil desktop');
    await otworz3D(page);
    const scena = page.getByTestId('scena-3d');
    const obrys = () => scena.evaluate((el) => getComputedStyle(el).outlineStyle);
    await scena.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(scena).toBeFocused();
    expect(await obrys()).not.toBe('none');
    // Spacer uruchomiony z klawiatury: fokus przechodzi na kontener i musi mieć obrys.
    const spacer = page.getByRole('button', { name: 'Spacer', exact: true });
    await spacer.focus();
    await page.keyboard.press('Enter');
    await expect(scena).toBeFocused();
    await expect(scena).toHaveAttribute('role', 'application');
    expect(await obrys()).not.toBe('none');
    expect(await scena.evaluate((el) => getComputedStyle(el).outlineWidth)).not.toBe('0px');
  });
});

test.describe('podgląd w czasie przygotowania', () => {
  test('w czasie ładowania widać napis z etapami, nie pustą biel', async ({ page }) => {
    // Opóźnienie fragmentów sceny: faza modułów trwa na tyle długo, by ją zobaczyć.
    await page.route(/\/assets\/Scena3D-[^/]*\.js$/, async (route) => {
      await new Promise((ok) => setTimeout(ok, 1500));
      await route.continue();
    });
    await page.goto('/');
    await page.getByRole('button', { name: '3D', exact: true }).click();
    const napis = 'Przygotowuję widok 3D — to może potrwać kilka sekund';
    await expect(page.getByText(napis).first()).toBeVisible();
    await expect(page.getByText('Moduły — trwa')).toBeVisible();
    await expect(page.getByTestId('scena-3d')).toBeVisible();
    await page.waitForFunction(
      () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
    );
    await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });
  });
});

test('telefon poziomo (844 × 390): „⋯ Widok” zwija przyciski, rozwinięte mieszczą się w oknie', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await otworz3D(page);
  await expect(page.getByTestId('widok-przycisk')).toBeVisible();
  await expect(page.getByTestId('widok-przybliz')).toBeHidden();
  await page.getByTestId('widok-przycisk').click();
  for (const id of ['widok-w-lewo', 'widok-przybliz', 'widok-z-boku', 'widok-przycisk']) {
    const r = await page.getByTestId(id).boundingBox();
    expect(r, id).not.toBeNull();
    expect(r?.x, id).toBeGreaterThanOrEqual(0);
    expect((r?.x ?? 0) + (r?.width ?? 0), id).toBeLessThanOrEqual(844);
    expect(r?.y, id).toBeGreaterThanOrEqual(0);
    expect((r?.y ?? 0) + (r?.height ?? 0), id).toBeLessThanOrEqual(390);
  }
});
