import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E13-01d — panel kondygnacji zaznaczonego domu (dom-1 z projektu startowego: sam parter).
 */

interface Zapisany {
  objects: {
    id: string;
    height?: number;
    floors?: { id: string; name: string; kind: string; height: number; slab: number }[];
    walls?: { openings: { id: string; floor?: string }[] }[];
  }[];
}

async function zapisz(page: Page): Promise<Zapisany['objects'][number]> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  const dom = (JSON.parse(tekst) as Zapisany).objects.find((o) => o.id === 'dom-1');
  if (!dom) throw new Error('Brak domu dom-1 w pliku');
  return dom;
}

const panelObiektu = (page: Page) => page.getByTestId('panel-obiektu');
const panelKond = (page: Page) => page.getByTestId('panel-kondygnacji');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(panelKond(page)).toBeVisible();
});

test('dom parterowy → piętrowy jednym „Dodaj piętro”, jedno „Cofnij” przywraca stan', async ({
  page,
}) => {
  const przed = await zapisz(page);
  expect(przed.floors).toHaveLength(1);
  await expect(page.getByTestId('przelacznik-kondygnacji')).toHaveCount(0);
  await expect(page.getByTestId('ostrzezenie-wysokosci')).toHaveCount(0);

  await panelKond(page).getByRole('button', { name: 'Dodaj piętro' }).click();
  const po = await zapisz(page);
  expect(po.floors?.map((f) => f.kind)).toEqual(['ground', 'upper']);
  expect(po.height).toBe((przed.height ?? 0) + 2600 + 250);
  // Rzut przełączył się na nowe piętro, a wysokość ścian zgadza się z kondygnacjami.
  await expect(
    page.getByTestId('przelacznik-kondygnacji').getByRole('button', { name: 'Piętro' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('ostrzezenie-wysokosci')).toHaveCount(0);

  await page.getByRole('button', { name: /^Cofnij/ }).click();
  expect(await zapisz(page)).toEqual(przed);
  await expect(page.getByTestId('przelacznik-kondygnacji')).toHaveCount(0);
});

test('ostrzeżenie zgodności wysokości pojawia się i znika po poprawce', async ({ page }) => {
  await panelKond(page).getByRole('button', { name: 'Dodaj piętro' }).click();
  const pole = panelKond(page).getByLabel('Piętro: wysokość w świetle');
  // Po fokusie pole przechodzi na tekst do edycji („2,60”); wpisujemy dopiero wtedy, inaczej
  // przerysowanie może dokleić wpis do starego tekstu.
  await pole.focus();
  await expect(pole).toHaveValue('2,60');
  await pole.fill('2,8');
  await pole.press('Enter');

  const ostrzezenie = page.getByTestId('ostrzezenie-wysokosci');
  await expect(ostrzezenie).toBeVisible();
  const dom = await zapisz(page);
  expect(dom.floors?.[1]?.height).toBe(2800);

  await ostrzezenie.getByRole('button', { name: /^Ustaw wysokość ścian/ }).click();
  await expect(ostrzezenie).toHaveCount(0);
  const poprawiony = await zapisz(page);
  expect(poprawiony.height).toBe(
    (poprawiony.floors ?? []).reduce((s, f) => s + f.height + f.slab, 0),
  );
});

test('usunięcie piętra wymaga potwierdzenia z liczbą elementów; parteru nie usuwa', async ({
  page,
}) => {
  await expect(panelKond(page).getByRole('button', { name: /^Usuń kondygnację/ })).toHaveCount(0);
  await panelKond(page).getByRole('button', { name: 'Dodaj piętro' }).click();
  // Okno dodane na aktywnym piętrze należy do piętra i znika razem z nim.
  await panelObiektu(page)
    .getByRole('button', { name: /^Dodaj okno — / })
    .first()
    .click();
  expect(
    (await zapisz(page)).walls
      ?.flatMap((w) => w.openings)
      .filter((o) => o.floor === 'dom-1-pietro'),
  ).toHaveLength(1);

  await panelKond(page).getByRole('button', { name: 'Usuń kondygnację Piętro' }).click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('Otwory (okna, drzwi): 1');
  await expect(okno).toContainText('Ściany działowe: 0');
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  expect((await zapisz(page)).floors).toHaveLength(2);

  await panelKond(page).getByRole('button', { name: 'Usuń kondygnację Piętro' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Usuń kondygnację' }).click();
  const po = await zapisz(page);
  expect(po.floors).toHaveLength(1);
  expect(po.walls?.flatMap((w) => w.openings).some((o) => o.floor === 'dom-1-pietro')).toBe(false);
});

test('lista otworów pokazuje tylko aktywną kondygnację', async ({ page }) => {
  const otworyParteru = await panelObiektu(page)
    .getByTestId(/^otwor-/)
    .count();
  expect(otworyParteru).toBeGreaterThan(0);
  await panelKond(page).getByRole('button', { name: 'Dodaj piętro' }).click();
  await expect(panelObiektu(page).getByTestId(/^otwor-/)).toHaveCount(0);

  await page
    .getByTestId('przelacznik-kondygnacji')
    .getByRole('button', { name: 'Parter', exact: true })
    .click();
  await expect(panelObiektu(page).getByTestId(/^otwor-/)).toHaveCount(otworyParteru);
});

test('panel kondygnacji jest osiągalny klawiaturą (role i etykiety)', async ({ page }) => {
  const dodaj = panelKond(page).getByRole('button', { name: 'Dodaj poddasze' });
  await dodaj.focus();
  await expect(dodaj).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panelKond(page).getByRole('list', { name: 'Lista kondygnacji' })).toBeVisible();
  await expect(panelKond(page).getByLabel('Poddasze: nazwa')).toBeVisible();
  // Poddasze jedno na dom — przycisk wyłączony po dodaniu.
  await expect(dodaj).toBeDisabled();
});
