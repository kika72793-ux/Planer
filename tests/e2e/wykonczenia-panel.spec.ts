import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E13-04c — panel wykończeń pokoju (wzorzec `wykonczenia-3d`): parter — lewy pokój z nadpisaniem
 * (`pokoj-lewy`), prawy bez nadpisania (panele laminowane); piętro — podłoga z nieznanego materiału.
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/wykonczenia-3d.planer.json', import.meta.url),
  'utf8',
);

interface Finish {
  material: string;
  color?: string;
}
interface Zapisany {
  objects: {
    id: string;
    floors?: { id: string; rooms: { id: string; floorFinish?: Finish }[] }[];
  }[];
}
interface Hak {
  wykonczenia: { pokoje: { kondygnacja: string; klucz: string; kolorPodlogi: string }[] };
}
type OknoZHakiem = { __scena?: Hak };

async function wczytaj(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wykonczenia.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function pokojeParteru(page: Page) {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const plik = JSON.parse(
    readFileSync((await (await pobieranie).path()) ?? '', 'utf8'),
  ) as Zapisany;
  return plik.objects.find((o) => o.id === 'dom-1')?.floors?.find((f) => f.id === 'dom-1-parter')
    ?.rooms;
}

const pokoje = (page: Page) => page.getByTestId('pokoj');
const panel = (page: Page) => page.getByTestId('panel-pomieszczen');
const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });

async function zaznaczPrawyPokojParteru(page: Page) {
  await expect(pokoje(page)).toHaveCount(2);
  await pokoje(page).first().click(); // największy: prawy, bez nadpisania
  await expect(panel(page).getByLabel('Nazwa pomieszczenia')).toHaveValue('Pomieszczenie 1');
}

test('kolor podłogi w panelu → kolor w 3D jedną operacją; Cofnij przywraca', async ({ page }) => {
  await wczytaj(page);
  await zaznaczPrawyPokojParteru(page);
  await panel(page).getByLabel('Kolor posadzki').fill('#2060c0');

  const po = await pokojeParteru(page);
  expect(po).toHaveLength(2);
  expect(po?.find((r) => r.id !== 'pokoj-lewy')?.floorFinish).toEqual({
    material: 'panele-laminowane',
    color: '#2060c0',
  });

  await przycisk(page, '3D').click();
  await page.waitForFunction(() => (window as unknown as OknoZHakiem).__scena !== undefined);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as OknoZHakiem).__scena?.wykonczenia.pokoje.filter(
            (p) => p.kondygnacja === 'dom-1-parter' && p.klucz !== 'pokoj-lewy',
          )[0]?.kolorPodlogi,
      ),
    )
    .toBe('#2060c0');

  await przycisk(page, '2D').click();
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  expect(await pokojeParteru(page)).toHaveLength(1);
});

test('nieznany materiał piętra: ostrzeżenie w panelu, wybór materiału je usuwa', async ({
  page,
}) => {
  await wczytaj(page);
  await page
    .getByTestId('przelacznik-kondygnacji')
    .getByRole('button', { name: 'Piętro', exact: true })
    .click();
  await expect(pokoje(page)).toHaveCount(1);
  await pokoje(page).first().click();
  const ostrzezenie = panel(page).getByTestId('ostrzezenie-wykonczenia');
  await expect(ostrzezenie).toContainText('parkiet-nieistniejacy');
  const material = panel(page).getByLabel('Materiał posadzki');
  await expect(material.locator('option:checked')).toHaveText('Nieznany: parkiet-nieistniejacy');

  await material.selectOption({ label: 'Płytki gresowe jasne' });
  await expect(ostrzezenie).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Przywróć domyślne' }).click();
  await expect(panel(page).getByRole('button', { name: 'Przywróć domyślne' })).toHaveCount(0);
});

test('materiał, domyślne oznaczone, „Przywróć domyślne” i przedmiar z sumami', async ({ page }) => {
  await wczytaj(page);
  await zaznaczPrawyPokojParteru(page);
  const material = panel(page).getByLabel('Materiał posadzki');
  await expect(material.locator('option:checked')).toHaveText(/\(domyślne\)/);
  await expect(panel(page).getByRole('button', { name: 'Przywróć domyślne' })).toHaveCount(0);

  await material.selectOption({ label: 'Płytki gresowe jasne' });
  const rooms = await pokojeParteru(page);
  expect(rooms?.find((r) => r.id !== 'pokoj-lewy')?.floorFinish).toEqual({
    material: 'plytki-gres-jasne',
  });
  await panel(page).getByRole('button', { name: 'Przywróć domyślne' }).click();
  expect((await pokojeParteru(page))?.find((r) => r.id !== 'pokoj-lewy')?.floorFinish).toBe(
    undefined,
  );

  const przedmiar = panel(page).getByTestId('przedmiar');
  await expect(przedmiar).toContainText('orientacyjnie');
  await expect(przedmiar.getByTestId('wiersz-przedmiaru')).toHaveCount(2);
  const suma = przedmiar.getByTestId('suma-przedmiaru');
  await expect(suma).toContainText('65,52 m²'); // posadzka: 25,56 + 39,96
  await expect(suma).toContainText('61,74 m²'); // sufit: 25,56 + 36,18 (bez otworu schodów)
});

test('klawiatura: lista materiału zmieniana strzałką, pola z etykietami', async ({ page }) => {
  await wczytaj(page);
  await zaznaczPrawyPokojParteru(page);
  await expect(panel(page).getByLabel('Kolor posadzki')).toBeVisible();
  await expect(panel(page).getByLabel('Kolor ścian')).toBeVisible();
  await expect(panel(page).getByLabel('Kolor sufitu')).toBeVisible();
  const material = panel(page).getByLabel('Materiał ścian');
  await material.focus();
  await expect(material).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await pokojeParteru(page))?.length).toBe(2);
});
