import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E13-03c — schody w rzucie 2D: wstawienie z palety na aktywnej kondygnacji, otwór w stropie
 * na kondygnacji wyżej, panel ze wskazówką 2h + s (ergonomia, nie przepis), jedno „Cofnij”.
 * Projekt: wzorzec `dom-3-kondygnacje` bez schodów (dodajemy własne).
 */

function projektBezSchodow(): string {
  const p = JSON.parse(
    readFileSync(new URL('../wzorcowe/dom-3-kondygnacje.planer.json', import.meta.url), 'utf8'),
  ) as { objects: { type: string; floors?: { stairs: unknown[] }[] }[] };
  for (const o of p.objects) for (const f of o.floors ?? []) f.stairs = [];
  return JSON.stringify(p);
}

async function wczytaj(page: Page, tekst: string) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'schody.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tekst),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const kondygnacja = (page: Page, nazwa: string) =>
  page.getByTestId('przelacznik-kondygnacji').getByRole('button', { name: nazwa, exact: true });
const panel = (page: Page) => page.getByTestId('panel-schodow');
const wskazowka = (page: Page) => page.getByTestId('wskazowka-schodow');

test('schody z palety na parterze: stopnie, otwór na piętrze, wskazówka 2h+s, jedno „Cofnij”', async ({
  page,
}) => {
  await wczytaj(page, projektBezSchodow());
  await expect(page.getByTestId('schody-kondygnacji')).toHaveCount(0);

  await page.getByRole('button', { name: 'Dodaj: schody' }).click();
  // 3000 mm / 17 podniesień → 16 stopni w rzucie; proste, linia ruchu ze strzałką.
  const schody = page.getByTestId('schody-kondygnacji');
  await expect(schody).toHaveCount(1);
  await expect(schody.getByTestId('stopien')).toHaveCount(16);
  await expect(schody.getByTestId('linia-ruchu')).toHaveCount(1);
  await expect(schody).toHaveAttribute('data-zaznaczony', 'true');

  await expect(panel(page)).toBeVisible();
  await expect(wskazowka(page)).toHaveAttribute('data-zgodna', 'tak');
  await expect(wskazowka(page)).toContainText('wskazówka ergonomiczna — nie przepis');

  // Na piętrze: schody parteru znikają, zostaje przerywany obrys otworu w stropie.
  await kondygnacja(page, 'Piętro').click();
  await expect(page.getByTestId('schody-kondygnacji')).toHaveCount(0);
  await expect(page.getByTestId('otwor-stropu')).toHaveCount(1);
  await kondygnacja(page, 'Parter').click();
  await expect(page.getByTestId('otwor-stropu')).toHaveCount(0);
  await expect(page.getByTestId('schody-kondygnacji')).toHaveCount(1);

  // Zmiana liczby podniesień przełącza wskazówkę; jedno „Cofnij” ją odwraca.
  await panel(page).getByRole('button', { name: 'schody-1' }).click();
  const pole = panel(page).getByLabel('Liczba podniesień');
  await pole.fill('10');
  await pole.press('Enter');
  await expect(wskazowka(page)).toHaveAttribute('data-zgodna', 'nie');
  await expect(wskazowka(page)).toContainText('powyżej zakresu');
  await expect(page.getByTestId('schody-kondygnacji').getByTestId('stopien')).toHaveCount(9);

  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  await expect(wskazowka(page)).toHaveAttribute('data-zgodna', 'tak');
  await expect(page.getByTestId('schody-kondygnacji').getByTestId('stopien')).toHaveCount(16);
});

test('schody wyższej kondygnacji nie są dostępne na najwyższej; klik w schody zaznacza je', async ({
  page,
}) => {
  await wczytaj(page, projektBezSchodow());
  await kondygnacja(page, 'Piętro').click();
  await page.getByRole('button', { name: 'Dodaj: schody' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'najwyższa' })).toBeVisible();
  await expect(page.getByTestId('schody-kondygnacji')).toHaveCount(0);

  await kondygnacja(page, 'Parter').click();
  await page.getByRole('button', { name: 'Dodaj: schody' }).click();
  await expect(page.getByTestId('schody-kondygnacji')).toHaveCount(1);
  // Odznaczenie i kliknięcie w stopień zaznacza schody (nie pokój/dom).
  await page.getByTestId('rzut').click({ position: { x: 5, y: 5 } });
  await expect(page.getByTestId('schody-kondygnacji')).not.toHaveAttribute(
    'data-zaznaczony',
    'true',
  );
  // Warstwa schodów nie przechwytuje wskaźnika (klik obsługuje rzut) — klikamy we współrzędnych.
  const ramka = await page.getByTestId('stopien').nth(8).boundingBox();
  if (!ramka) throw new Error('brak stopnia');
  await page.mouse.click(ramka.x + ramka.width / 2, ramka.y + ramka.height / 2);
  await expect(page.getByTestId('schody-kondygnacji')).toHaveAttribute('data-zaznaczony', 'true');
});
