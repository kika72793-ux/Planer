import { expect, test, type Page } from '@playwright/test';

/*
 * E8-01 — ściana działowa: dodanie z palety, pas na rzucie, drzwi z panelu (przerwa i łuk),
 * obiekt w scenie 3D (hak `__scena`).
 */

interface Klatka {
  obiekty: Record<string, { min: number[]; max: number[] }>;
}

const obiekt = (page: Page, id: string) => page.locator(`[data-testid="obiekt"][data-id="${id}"]`);
const panel = (page: Page) => page.getByTestId('panel-obiektu');

test('ściana działowa z palety: widoczna na rzucie, drzwi z panelu, obiekt w 3D', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByRole('button', { name: 'Dodaj: ściana działowa' }).click();

  const sciana = obiekt(page, 'sciana-1');
  await expect(sciana).toHaveAttribute('data-typ', 'partition');
  await expect(sciana).toHaveAttribute('data-zaznaczony', 'true');
  await expect(sciana.getByTestId('pas-sciany')).toHaveCount(1);
  await expect(sciana.getByTestId('pas-sciany')).toBeVisible();
  await expect(sciana.getByTestId('dlugosc-odcinka')).toHaveText('4,00 m');

  await expect(panel(page)).toContainText('Ściana działowa'); // nagłówek z wielkiej litery (E23-03b)
  await expect(panel(page).getByLabel('Grubość')).toBeVisible();
  await panel(page).getByRole('button', { name: 'Dodaj drzwi' }).click();
  await expect(sciana.getByTestId('pas-sciany')).toHaveCount(2);
  await expect(sciana.getByTestId('luk-drzwi')).toHaveCount(1);
  await expect(panel(page).getByTestId('drzwi-sciany')).toHaveCount(1);

  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena !== undefined,
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const h = (window as never as { __scena?: { klatki: Klatka[] } }).__scena;
        const k = h?.klatki[h.klatki.length - 1];
        const o = k?.obiekty['sciana-1'];
        // Wysokość ściany 2,7 m (oś y sceny).
        return o ? Math.round(((o.max[1] ?? 0) - (o.min[1] ?? 0)) * 1000) : null;
      }),
    )
    .toBe(2700);
});
