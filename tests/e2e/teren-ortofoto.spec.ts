import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E11-03c — zdjęcie (ortofotomapa) jako tekstura terenu 3D. Dane przez hak testowy (`window.__ortofotoTestowe`,
 * tylko build e2e): obraz generowany na płótnie (północ czerwona, południe niebieskie), układ mozaiki wokół
 * demo 20 × 48 m. Brak połączenia z GUGiK. Sprawdzamy: tekstura powstaje (licznik w haku), atrybucja z danych
 * w nakładce, wyłączenie poziomem jakości zwalnia teksturę, bez zdjęcia scena jak dotąd.
 */

interface Haki {
  klatki: unknown[];
  jakosc: { poziom: number };
  terenNmt: { tekstura: { zywych: number; szerokoscPx: number | null; wysokoscPx: number | null } };
  ustawPoziom(p: number): void;
}
const hak = <T>(page: Page, f: (h: Haki) => T) =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

const ATRYBUCJA =
  'Ortofotomapa: Główny Urząd Geodezji i Kartografii (geoportal.gov.pl), pobrano 2026-11-12';

async function otworz3D(page: Page, zeZdjeciem: boolean) {
  if (zeZdjeciem) {
    await page.addInitScript((atrybucja) => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 128;
      const g = c.getContext('2d');
      if (g) {
        g.fillStyle = '#d33';
        g.fillRect(0, 0, 64, 64);
        g.fillStyle = '#33d';
        g.fillRect(0, 64, 64, 64);
      }
      (window as never as { __ortofotoTestowe: unknown }).__ortofotoTestowe = {
        plan: {
          prostokat: { xMm: -10_000, yMm: 60_000, szerokoscMm: 40_000, wysokoscMm: 80_000 },
          szerokoscPx: 64,
          wysokoscPx: 128,
        },
        adres: c.toDataURL('image/png'),
        atrybucja,
      };
    }, ATRYBUCJA);
  }
  await page.goto('/');
  await expect(page.getByTestId('wybor-pliku')).toBeAttached();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'demo.planer.json',
    mimeType: 'application/json',
    buffer: readFileSync(new URL('../wzorcowe/demo-20x48.planer.json', import.meta.url)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
}

async function poziom(page: Page, p: number) {
  await page.evaluate((n) => (window as never as { __scena: Haki }).__scena.ustawPoziom(n), p);
  await page.waitForFunction(
    (n) => (window as never as { __scena: Haki }).__scena.jakosc.poziom === n,
    p,
  );
}

test('bez zdjęcia: brak tekstury i atrybucji, scena jak dotąd', async ({ page }) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await otworz3D(page, false);
  await poziom(page, 1);
  expect((await hak(page, (h) => h.terenNmt)).tekstura.zywych).toBe(0);
  await expect(page.getByTestId('atrybucja-geoportalu-3d')).toHaveCount(0);
  expect(bledy).toEqual([]);
});

test('ze zdjęciem: tekstura i atrybucja; poziom 4 wyłącza i zwalnia; powrót wczytuje', async ({
  page,
}) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await otworz3D(page, true);
  await poziom(page, 1);
  await page.waitForFunction(
    () => (window as never as { __scena: Haki }).__scena.terenNmt.tekstura.zywych === 1,
  );
  const t = (await hak(page, (h) => h.terenNmt)).tekstura;
  expect([t.szerokoscPx, t.wysokoscPx]).toEqual([64, 128]);
  await expect(page.getByTestId('atrybucja-geoportalu-3d')).toHaveText(ATRYBUCJA);

  await poziom(page, 4);
  await page.waitForFunction(
    () => (window as never as { __scena: Haki }).__scena.terenNmt.tekstura.zywych === 0,
  );
  await expect(page.getByTestId('atrybucja-geoportalu-3d')).toHaveCount(0);

  await poziom(page, 2);
  await page.waitForFunction(
    () => (window as never as { __scena: Haki }).__scena.terenNmt.tekstura.zywych === 1,
  );
  await expect(page.getByTestId('atrybucja-geoportalu-3d')).toBeVisible();
  expect(bledy).toEqual([]);
});

test('nakładka atrybucji nie zasłania kontrolek sceny', async ({ page }) => {
  await otworz3D(page, true);
  await poziom(page, 1);
  await expect(page.getByTestId('atrybucja-geoportalu-3d')).toBeVisible();
  const wynik = await page.evaluate(() => {
    const a = document.querySelector('[data-testid="atrybucja-geoportalu-3d"]');
    const scena = document.querySelector('[data-testid="scena-3d"]');
    if (!a || !scena) return { blad: 'brak elementów' };
    const r = a.getBoundingClientRect();
    const kolizje: string[] = [];
    let liczba = 0;
    for (const el of scena.querySelectorAll('button, input, select, [role="group"]')) {
      if (a.contains(el) || el.contains(a)) continue;
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      liczba++;
      if (r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top)
        kolizje.push(el.textContent?.trim().slice(0, 30) || el.tagName);
    }
    return { kolizje, liczba, fontPx: parseFloat(getComputedStyle(a).fontSize) };
  });
  expect(wynik).toMatchObject({ kolizje: [] });
  expect((wynik as { liczba: number }).liczba).toBeGreaterThan(3);
  expect((wynik as { fontPx: number }).fontPx).toBeGreaterThanOrEqual(12);
});
