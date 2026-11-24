import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/**
 * E2-11, poprawki po recenzji: okno potwierdzenia zmiany kształtu jest modalne (skróty
 * globalne wstrzymane, Tab krąży, fokus wraca), a okna dachowe poza nowym dachem są usuwane
 * w tym samym kroku. Dom demo: 10 × 10 m, dach dwuspadowy.
 */
const panel = (page: Page) => page.getByTestId('panel-obiektu');
const radioL = (page: Page) => panel(page).getByRole('radio', { name: '„L”', exact: true });
const potwierdzenie = (page: Page) => page.getByRole('alertdialog');

async function zapisz(page: Page): Promise<Record<string, unknown>> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8'));
}

const domZPliku = (plik: Record<string, unknown>) => {
  const d = (plik.objects as Record<string, unknown>[]).find((o) => o.id === 'dom-1');
  if (!d) throw new Error('brak domu');
  return d as { roof: { type: string; windows: { id: string }[] } };
};

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panel(page)).toBeVisible();
});

test('okno potwierdzenia: skróty globalne wstrzymane, Tab krąży, fokus startuje na „Anuluj” i wraca', async ({
  page,
}) => {
  // Zmiana dachu daje wpis w historii (Ctrl+Z miałby co cofać), Ctrl+C — schowek obiektów.
  await panel(page).getByLabel('Typ dachu').selectOption('hip');
  await expect(panel(page).getByLabel('Typ dachu')).toHaveValue('hip');
  await page.keyboard.press('Control+c');
  const przed = await zapisz(page);

  await radioL(page).click();
  const okno = potwierdzenie(page);
  await expect(okno).toBeVisible();
  const anuluj = okno.getByRole('button', { name: 'Anuluj' });
  const zgoda = okno.getByRole('button', { name: 'Zmień kształt' });
  await expect(anuluj).toBeFocused();

  for (const skrot of ['Delete', 'Backspace', 'Control+z', 'Control+y', 'Control+v', 'Control+d']) {
    await page.keyboard.press(skrot);
  }
  await expect(okno).toBeVisible();

  // Tab krąży w oknie, Shift+Tab też.
  await page.keyboard.press('Tab');
  await expect(zgoda).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(anuluj).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(zgoda).toBeFocused();

  // Esc zamyka, fokus wraca na radio „L”, a projekt się nie zmienił.
  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);
  await expect(radioL(page)).toBeFocused();
  const po = await zapisz(page);
  expect(po.objects).toEqual(przed.objects);
  expect((po.history as unknown[]).length).toBe((przed.history as unknown[]).length);
  await expect(panel(page).getByLabel('Typ dachu')).toHaveValue('hip');

  // Po zamknięciu skróty znów działają: Ctrl+Z cofa zmianę dachu.
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.keyboard.press('Control+z');
  await expect(panel(page).getByLabel('Typ dachu')).toHaveValue('gable');
});

test('okno potwierdzenia: Anuluj i zgoda oddają fokus elementowi otwierającemu', async ({
  page,
}) => {
  await radioL(page).click();
  await potwierdzenie(page).getByRole('button', { name: 'Anuluj' }).click();
  await expect(potwierdzenie(page)).toHaveCount(0);
  await expect(radioL(page)).toBeFocused();

  await radioL(page).click();
  await potwierdzenie(page).getByRole('button', { name: 'Zmień kształt' }).click();
  await expect(potwierdzenie(page)).toHaveCount(0);
  await expect(radioL(page)).toBeChecked();
  await expect(radioL(page)).toBeFocused();
});

test('okno dachowe poza nowym dachem: wymienione w oknie, usunięte razem ze zmianą, jedno cofnij', async ({
  page,
}) => {
  const projekt = await zapisz(page);
  const d = (projekt.objects as Record<string, unknown>[]).find((o) => o.id === 'dom-1') as {
    roof: { windows: unknown[] };
  };
  // „dach-ok” zmieści się w dachu „L”, „dach-poza” leży w wycięciu (narożnik 6,7–10 m).
  d.roof.windows = [
    { id: 'dach-ok', pos: [1000, 1000], size: [1000, 1000] },
    { id: 'dach-poza', pos: [8000, 8000], size: [1000, 1000] },
  ];
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'okna.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(projekt)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();

  await radioL(page).click();
  const okno = potwierdzenie(page);
  await expect(okno).toContainText('okno dachowe „dach-poza”');
  await expect(okno).not.toContainText('dach-ok');
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  expect(domZPliku(await zapisz(page)).roof.windows).toHaveLength(2);

  await radioL(page).click();
  await potwierdzenie(page).getByRole('button', { name: 'Zmień kształt' }).click();
  await expect(radioL(page)).toBeChecked();
  const po = domZPliku(await zapisz(page));
  expect(po.roof.type).toBe('flat');
  expect(po.roof.windows.map((o) => o.id)).toEqual(['dach-ok']);

  await page.getByRole('button', { name: /^Cofnij/ }).click();
  const cofniete = domZPliku(await zapisz(page));
  expect(cofniete.roof.type).toBe('gable');
  expect(cofniete.roof.windows.map((o) => o.id)).toEqual(['dach-ok', 'dach-poza']);
  await expect(panel(page).getByRole('radio', { name: 'prostokąt', exact: true })).toBeChecked();
});
