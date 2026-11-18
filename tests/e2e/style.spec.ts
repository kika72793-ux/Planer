import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E15-03b — karta stylów wnętrza (wzorzec `wykonczenia-3d`: parter — lewy pokój z własną czerwoną podłogą
 * `pokoj-lewy`, prawy bez nadpisania). Styl „Klasyczny” (ciemna deska, bordowa tapicerka) zmienia kolor
 * podłogi i dywanu w 3D (próbki pikseli) jedną operacją; własna podłoga lewego pokoju zostaje, dopóki
 * nie wybrano „Zastosuj też do nadpisanych”.
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/wykonczenia-3d.planer.json', import.meta.url),
  'utf8',
);

interface MebelPliku {
  pos: number[];
  size: number[];
}
interface Zapisany {
  objects: {
    id: string;
    pos?: number[];
    interiorStyle?: string;
    floors?: { furniture: MebelPliku[] }[];
  }[];
}
interface Hak {
  kamera: { pozycja: number[] };
  wykonczenia: { pokoje: { kondygnacja: string; klucz: string; kolorPodlogi: string }[] };
  ekranZMm(x: number, y: number, h: number): [number, number] | null;
}
type OknoZHakiem = { __scena?: Hak };
type Rgb = [number, number, number];

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const karta = (page: Page) => page.getByTestId('karta-stylow');
const pokoje = (page: Page) => page.getByTestId('pokoj');

async function wczytaj(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'style.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(WZORZEC),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function plik(page: Page) {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const dane = JSON.parse(
    readFileSync((await (await pobieranie).path()) ?? '', 'utf8'),
  ) as Zapisany;
  const dom = dane.objects.find((o) => o.id === 'dom-1');
  if (!dom) throw new Error('Brak domu dom-1');
  return dom;
}

async function stabilnaKamera(page: Page) {
  let poprzednia = '';
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    const teraz = await page.evaluate(() =>
      JSON.stringify((window as unknown as OknoZHakiem).__scena?.kamera),
    );
    if (teraz === poprzednia) return;
    poprzednia = teraz;
  }
  throw new Error('kamera się nie ustabilizowała');
}

async function widokZGory(page: Page) {
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as OknoZHakiem).__scena !== undefined);
  await page.getByTestId('kondygnacje-pokaz-do').selectOption({ label: 'Parter' });
  await stabilnaKamera(page);
  const p = await page.getByTestId('scena-3d').boundingBox();
  if (!p) throw new Error('brak płótna');
  const x = p.x + p.width / 2;
  await page.mouse.move(x, p.y + p.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(x, p.y + p.height - 10, { steps: 12 });
  await page.mouse.up();
  await stabilnaKamera(page);
}

async function piksel(page: Page, [x, y]: [number, number]): Promise<Rgb> {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  const dane: Buffer[] = [];
  for (let i = 8; i < png.length;) {
    const dl = png.readUInt32BE(i);
    if (png.toString('ascii', i + 4, i + 8) === 'IDAT') dane.push(png.subarray(i + 8, i + 8 + dl));
    i += 12 + dl;
  }
  const surowe = inflateSync(Buffer.concat(dane));
  return [surowe[1] as number, surowe[2] as number, surowe[3] as number];
}

const jasnosc = ([r, g, b]: Rgb) => r + g + b;

async function pikselMm(page: Page, [x, y]: [number, number], h: number) {
  const p = await page.evaluate(
    ([a, b, c]) => (window as unknown as OknoZHakiem).__scena?.ekranZMm(a, b, c),
    [x, y, h] as [number, number, number],
  );
  expect(p, 'punkt widoczny na płótnie').not.toBeNull();
  return piksel(page, p as [number, number]);
}

const kolorPodlogi = (page: Page, klucz: string) =>
  page.evaluate(
    (k) =>
      (window as unknown as OknoZHakiem).__scena?.wykonczenia.pokoje.find(
        (p) =>
          p.kondygnacja === 'dom-1-parter' &&
          (k === 'prawy' ? p.klucz !== 'pokoj-lewy' : p.klucz === k),
      )?.kolorPodlogi,
    klucz,
  );

/** Wczytuje projekt, zaznacza prawy pokój parteru i wstawia w jego środek dywan (tapicerka). */
async function zDywanem(page: Page) {
  await wczytaj(page);
  await expect(pokoje(page)).toHaveCount(2);
  await pokoje(page).first().click();
  const sekcja = page.getByTestId('sekcja-mebli');
  await sekcja.getByLabel('Szukaj mebla').fill('dywan');
  await sekcja
    .getByRole('list', { name: 'Katalog mebli' })
    .getByRole('button', { name: /Dywan 200/ })
    .click();
  await expect(page.getByTestId('panel-mebla')).toBeVisible();
  const dom = await plik(page);
  const dywan = dom.floors?.[0]?.furniture[0];
  if (!dom.pos || !dywan) throw new Error('Brak dywanu');
  const srodek: [number, number] = [
    (dom.pos[0] ?? 0) + (dywan.pos[0] ?? 0) + (dywan.size[0] ?? 0) / 2,
    (dom.pos[1] ?? 0) + (dywan.pos[1] ?? 0) + (dywan.size[1] ?? 0) / 2,
  ];
  // Podłoga obok dywanu (poza jego obrysem, wciąż w prawym pokoju).
  const podloga: [number, number] = [srodek[0] + 1900, srodek[1]];
  return { srodek, podloga };
}

async function wybierzKlasyczny(page: Page) {
  await karta(page)
    .getByRole('radio', { name: /Klasyczny/ })
    .check();
}

test('styl zmienia podłogę i dywan w 3D jedną operacją; własna podłoga zostaje; Cofnij przywraca', async ({
  page,
}) => {
  const { srodek, podloga } = await zDywanem(page);
  await widokZGory(page);
  const podlogaPrzed = await pikselMm(page, podloga, 20);
  const dywanPrzed = await pikselMm(page, srodek, 20);
  expect(await kolorPodlogi(page, 'prawy')).toBe('#c8a678');
  expect(await kolorPodlogi(page, 'pokoj-lewy')).toBe('#d02020');

  await przycisk(page, '2D').click();
  await wybierzKlasyczny(page);
  await karta(page).getByRole('button', { name: 'Zastosuj', exact: true }).click();
  await expect(karta(page).getByTestId('aktualny-styl')).toContainText('Klasyczny');
  expect((await plik(page)).interiorStyle).toBe('klasyczny');

  await widokZGory(page);
  expect(await kolorPodlogi(page, 'prawy')).toBe('#5a3e2b');
  expect(await kolorPodlogi(page, 'pokoj-lewy')).toBe('#d02020'); // własna podłoga zostaje
  const podlogaPo = await pikselMm(page, podloga, 20);
  expect(jasnosc(podlogaPo)).toBeLessThan(jasnosc(podlogaPrzed) - 100);
  const dywanPo = await pikselMm(page, srodek, 20);
  expect(dywanPo[0]).toBeGreaterThan(dywanPo[1] * 1.3); // bordowa tapicerka
  expect(dywanPrzed[0]).toBeLessThan(dywanPrzed[1] * 1.3); // dywan z katalogu nie jest bordowy

  // Jedno „Cofnij” przywraca wszystko.
  await przycisk(page, '2D').click();
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  expect((await plik(page)).interiorStyle).toBeUndefined();
  await widokZGory(page);
  expect(await kolorPodlogi(page, 'prawy')).toBe('#c8a678');
  const dywanPoCofnieciu = await pikselMm(page, srodek, 20);
  expect(dywanPoCofnieciu[0]).toBeLessThan(dywanPoCofnieciu[1] * 1.3);
});

test('„Zastosuj też do nadpisanych” czyści własną podłogę (jedna operacja); „Bez stylu” zdejmuje styl', async ({
  page,
}) => {
  await wczytaj(page);
  await pokoje(page).first().click();
  await expect(karta(page)).toBeVisible();
  await expect(karta(page).getByTestId('probka-stylu')).toHaveCount(25); // 5 stylów × 5 ról
  await expect(karta(page).getByRole('button', { name: 'Bez stylu' })).toBeDisabled();
  await expect(karta(page)).toContainText('Nadpisania własne: pokoje 2');

  await wybierzKlasyczny(page);
  await karta(page).getByRole('button', { name: 'Zastosuj też do nadpisanych' }).click();
  await expect(karta(page)).toContainText('Nadpisania własne: pokoje 0');
  await widokZGory(page);
  expect(await kolorPodlogi(page, 'pokoj-lewy')).toBe('#5a3e2b');

  await przycisk(page, '2D').click();
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(karta(page)).toContainText('Nadpisania własne: pokoje 2');
  expect((await plik(page)).interiorStyle).toBeUndefined();

  await wybierzKlasyczny(page);
  await karta(page).getByRole('button', { name: 'Zastosuj', exact: true }).click();
  await karta(page).getByRole('button', { name: 'Bez stylu' }).click();
  expect((await plik(page)).interiorStyle).toBeUndefined();
  await expect(karta(page).getByTestId('aktualny-styl')).toContainText('Bez stylu');
});

test('karta stylów osiągalna klawiaturą (grupa radiowa, przyciski z nazwami)', async ({ page }) => {
  await wczytaj(page);
  await pokoje(page).first().click();
  const grupa = karta(page).getByRole('radiogroup');
  await expect(grupa).toBeVisible();
  const nowoczesny = karta(page).getByRole('radio', { name: /Nowoczesny/ });
  await nowoczesny.focus();
  await expect(nowoczesny).toBeFocused();
  await page.keyboard.press('Space');
  await expect(nowoczesny).toBeChecked();
  await karta(page).getByRole('button', { name: 'Zastosuj', exact: true }).focus();
  await page.keyboard.press('Enter');
  expect((await plik(page)).interiorStyle).toBe('nowoczesny');
});
