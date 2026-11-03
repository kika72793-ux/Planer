import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { validateBytes } from 'gltf-validator';

/*
 * E9-06 — eksport 3D do `.glb` (Unreal Engine 5, Twinmotion, Blender). Opcja w menu „Zdjęcie”.
 * Telefon: opcja działa tak samo jak na komputerze — model powstaje z danych projektu (bez rysowania
 * ani tekstur), więc nie zużywa pamięci karty graficznej; to kilkaset kB siatek w pamięci.
 */

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });

test('eksport 3D (.glb): pobiera plik glTF 2 bez błędów walidatora', async ({ page, isMobile }) => {
  await page.goto('/');
  const trzyD = przycisk(page, '3D');
  await expect(trzyD).toBeVisible();
  if ((await trzyD.getAttribute('aria-pressed')) !== 'true') {
    await (isMobile ? trzyD.tap() : trzyD.click());
  }
  await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });

  const zdjecie = przycisk(page, 'Zdjęcie');
  await (isMobile ? zdjecie.tap() : zdjecie.click());
  const pozycja = page
    .getByRole('menu', { name: 'Zdjęcie widoku 3D' })
    .getByRole('menuitem', { name: 'Eksport 3D (.glb) — Unreal, Twinmotion, Blender' });
  await expect(pozycja).toBeVisible();
  await expect(pozycja).toHaveAccessibleDescription('W Unreal: Import → plik .glb, skala 1.');

  const [pobranie] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    isMobile ? pozycja.tap() : pozycja.click(),
  ]);
  expect(pobranie.suggestedFilename()).toMatch(/^planer-dzialka-\d{4}-\d{2}-\d{2}\.glb$/);
  const bajty = readFileSync(await pobranie.path());

  expect(bajty.readUInt32LE(0)).toBe(0x46546c67);
  expect(bajty.readUInt32LE(4)).toBe(2);
  expect(bajty.readUInt32LE(8)).toBe(bajty.length);
  const raport = await validateBytes(new Uint8Array(bajty));
  expect(raport.issues.messages.filter((m) => m.severity === 0)).toEqual([]);
  expect(raport.issues.numErrors).toBe(0);

  // Komunikat końcowy (aria-live, nie role=status) z podpowiedzią dla Unreal.
  await expect(page.getByTestId('scena-3d-status')).toContainText('Zapisano plik planer-dzialka-');
  await expect(page.getByTestId('scena-3d-status')).toContainText('W Unreal: Import');
  await expect(page.getByTestId('scena-3d-status')).not.toHaveAttribute('role', 'status');
});
