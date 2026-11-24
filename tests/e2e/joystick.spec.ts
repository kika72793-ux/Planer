import { expect, test } from '@playwright/test';
import { klikNaglowka } from './naglowek';

test('pomoc skrótów opisuje sterowanie spacerem (klawiatura, mysz, joystick)', async ({ page }) => {
  await page.goto('/');
  await klikNaglowka(page, 'Skróty');
  const sekcja = page.getByRole('region', { name: 'Skróty klawiaturowe' });
  await expect(sekcja).toBeVisible();
  for (const tekst of [
    'W / S, ↑ / ↓ (spacer 3D)',
    'A / D (spacer 3D)',
    '← / → (spacer 3D)',
    'Shift (spacer 3D)',
    'Przeciąganie myszą',
    'Joystick',
    'Esc (spacer 3D)',
  ]) {
    await expect(sekcja.locator('kbd', { hasText: tekst }).first()).toBeVisible();
  }
  await expect(sekcja).toContainText('zakończ spacer');
});
