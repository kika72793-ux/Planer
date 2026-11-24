import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E3-03 (ADR-023): zieleń na rzucie 2D — symbole drzew i krzewu, zaznaczenie kliknięciem w koronę.
 * Projekt: demo 20 × 48 m z dopisanymi drzewami (schemat zmigrowany przy wczytaniu).
 */

const demo = JSON.parse(
  readFileSync(new URL('../wzorcowe/demo-20x48.planer.json', import.meta.url), 'utf8'),
) as { objects: unknown[] };
const projekt = {
  ...demo,
  objects: [
    ...demo.objects,
    {
      id: 'lis',
      type: 'tree',
      pos: [1000, 30_000],
      rot: 0,
      size: [4000, 4000],
      kind: 'deciduous',
      height: 6000,
    },
    {
      id: 'igl',
      type: 'tree',
      pos: [8000, 30_000],
      rot: 0,
      size: [4000, 4000],
      kind: 'conifer',
      height: 8000,
    },
    { id: 'krz', type: 'shrub', pos: [15_000, 30_000], rot: 0, size: [1500, 1500], height: 1500 },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'zielen.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(projekt)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
});

const obiekt = (page: Page, id: string) => page.locator(`[data-testid="obiekt"][data-id="${id}"]`);

test('symbole: liściaste z pniem, iglaste z pniem i promieniami, krzew bez pnia', async ({
  page,
}) => {
  await expect(obiekt(page, 'lis').getByTestId('pien-drzewa')).toHaveCount(1);
  await expect(obiekt(page, 'lis').getByTestId('promienie-korony')).toHaveCount(0);
  await expect(obiekt(page, 'igl').getByTestId('pien-drzewa')).toHaveCount(1);
  await expect(obiekt(page, 'igl').getByTestId('promienie-korony')).toHaveCount(1);
  await expect(obiekt(page, 'krz').getByTestId('pien-drzewa')).toHaveCount(0);
  await expect(obiekt(page, 'krz').getByTestId('promienie-korony')).toHaveCount(0);
  for (const id of ['lis', 'igl', 'krz'])
    await expect(obiekt(page, id).getByTestId('obrys-obiektu')).toBeVisible();
});

test('kliknięcie w koronę (poza pniem) zaznacza drzewo', async ({ page }) => {
  const box = await obiekt(page, 'lis').getByTestId('obrys-obiektu').boundingBox();
  if (!box) throw new Error('brak korony');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.8);
  await expect(obiekt(page, 'lis')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(obiekt(page, 'igl')).not.toHaveAttribute('data-zaznaczony', 'true');
});
