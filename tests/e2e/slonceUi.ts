import type { Page } from '@playwright/test';

/**
 * Suwak godziny słońca. Na wąskim lub niskim ekranie panel „Słońce” jest zwinięty pod przyciskiem
 * (E20-06, E23-04b) — rozwija go, jeśli trzeba (bez ponownego zwijania przy kolejnym wywołaniu).
 */
export async function suwakGodziny(page: Page) {
  const przycisk = page.getByTestId('slonce-przycisk');
  if ((await przycisk.isVisible()) && (await przycisk.getAttribute('aria-expanded')) !== 'true') {
    await przycisk.click();
  }
  return page.getByTestId('slonce-godzina');
}
