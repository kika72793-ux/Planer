import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

/*
 * E15-02d — paleta mebli i panel mebla (wzorzec `pomieszczenia-prostokat-3-pokoje`: dom 10 × 8 m,
 * ściany 400, lewy pokój 3550 × 7200 mm w układzie lokalnym x 400…3950, y 400…7600).
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/pomieszczenia-prostokat-3-pokoje.planer.json', import.meta.url),
  'utf8',
);
const WZORZEC_MEBLE = readFileSync(
  new URL('../wzorcowe/meble-3d.planer.json', import.meta.url),
  'utf8',
);

interface MebelPliku {
  id: string;
  catalogId: string;
  pos: number[];
  size: number[];
  color?: string;
  mirror?: boolean;
}
interface Zapisany {
  objects: { id: string; floors?: { id: string; furniture: MebelPliku[] }[] }[];
}

async function wczytaj(page: Page, projekt = WZORZEC) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'meble.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(projekt),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function meblePiter(page: Page): Promise<MebelPliku[]> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  const plik = JSON.parse(
    readFileSync((await (await pobieranie).path()) ?? '', 'utf8'),
  ) as Zapisany;
  return plik.objects.find((o) => o.id === 'dom-1')?.floors?.[0]?.furniture ?? [];
}

const pokoje = (page: Page) => page.getByTestId('pokoj');
const panelPokoju = (page: Page) => page.getByTestId('panel-pomieszczen');
const sekcja = (page: Page) => page.getByTestId('sekcja-mebli');
const panelMebla = (page: Page) => page.getByTestId('panel-mebla');
const katalog = (page: Page) => sekcja(page).getByRole('list', { name: 'Katalog mebli' });

/** Zaznacza lewy (największy) pokój i nadaje mu funkcję „Sypialnia”. */
async function sypialnia(page: Page) {
  await expect(pokoje(page)).toHaveCount(3);
  await pokoje(page).first().click();
  await panelPokoju(page).getByLabel('Funkcja pomieszczenia').selectOption('bedroom');
  await expect(sekcja(page)).toContainText('Wstawianie w środek pokoju');
}

test('łóżko wstawione w środek sypialni leży na aktywnej kondygnacji wewnątrz pokoju', async ({
  page,
}) => {
  await wczytaj(page);
  await sypialnia(page);
  // Filtr wg funkcji pokoju: sofa (salon) niewidoczna, łóżko widoczne; bez filtra — sofa wraca.
  await expect(katalog(page).getByText('Sofa trzyosobowa')).toHaveCount(0);
  await sekcja(page)
    .getByLabel(/Tylko do funkcji pokoju/)
    .uncheck();
  await expect(katalog(page).getByText('Sofa trzyosobowa')).toHaveCount(1);
  await sekcja(page)
    .getByLabel(/Tylko do funkcji pokoju/)
    .check();

  await sekcja(page).getByLabel('Szukaj mebla').fill('łóżko 160');
  await expect(katalog(page).getByRole('button')).toHaveCount(1);
  await katalog(page)
    .getByRole('button', { name: /Łóżko 160/ })
    .click();
  await expect(panelMebla(page)).toBeVisible();

  const meble = await meblePiter(page);
  expect(meble).toHaveLength(1);
  const [lozko] = meble;
  expect(lozko?.catalogId).toBe('lozko-160');
  expect(lozko?.size).toEqual([1700, 2100, 1100]);
  const x = lozko?.pos[0] ?? 0;
  const y = lozko?.pos[1] ?? 0;
  expect(x).toBeGreaterThanOrEqual(400);
  expect(x + 1700).toBeLessThanOrEqual(3950);
  expect(y).toBeGreaterThanOrEqual(400);
  expect(y + 2100).toBeLessThanOrEqual(7600);
});

test('duplikat ma nowe id; zmiana koloru to jedna operacja, „Cofnij” przywraca', async ({
  page,
}) => {
  await wczytaj(page);
  await sypialnia(page);
  await katalog(page)
    .getByRole('button', { name: /Szafka nocna/ })
    .click();
  await expect(panelMebla(page)).toBeVisible();

  await panelMebla(page).getByLabel('Kolor mebla').fill('#2060c0');
  expect((await meblePiter(page))[0]?.color).toBe('#2060c0');
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  expect((await meblePiter(page))[0]?.color).toBeUndefined();

  await panelMebla(page).getByRole('button', { name: 'Duplikuj' }).click();
  const po = await meblePiter(page);
  expect(po).toHaveLength(2);
  expect(new Set(po.map((m) => m.id)).size).toBe(2);
  expect(po[1]?.catalogId).toBe(po[0]?.catalogId);
});

test('pola panelu: położenie, obrót, odbicie, ostrzeżenie „ergonomia — nie przepis”, usunięcie', async ({
  page,
}) => {
  await wczytaj(page);
  await sypialnia(page);
  await katalog(page)
    .getByRole('button', { name: /Szafa 200/ })
    .click();
  const panel = panelMebla(page);
  await expect(panel.getByLabel('Szerokość mebla')).toHaveValue('2,00 m');
  await expect(panel.getByLabel('Szerokość mebla')).toHaveAttribute('readonly', '');

  const x = panel.getByLabel('Mebel: położenie x (narożnik)');
  // Po fokusie pole przechodzi na tekst do edycji; wpisujemy dopiero wtedy (jak w kondygnacje-panel).
  await x.focus();
  await expect(x).toHaveValue('1,175');
  await x.fill('1');
  await x.press('Enter');
  expect((await meblePiter(page))[0]?.pos[0]).toBe(1000);

  await panel.getByRole('button', { name: 'Odbij' }).click();
  expect((await meblePiter(page))[0]?.mirror).toBe(true);
  await expect(panel.getByRole('button', { name: 'Odbij' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await expect(panel.getByTestId('ostrzezenia-mebla')).toContainText('ergonomia — nie przepis');

  await panel.getByRole('button', { name: 'Usuń mebel' }).click();
  await expect(panelMebla(page)).toHaveCount(0);
  expect(await meblePiter(page)).toHaveLength(0);
});

test('panel osiągalny klawiaturą: wstawienie Enterem, pola z etykietami', async ({ page }) => {
  await wczytaj(page);
  await sypialnia(page);
  const przycisk = katalog(page).getByRole('button', { name: /Łóżko pojedyncze 90/ });
  await przycisk.focus();
  await expect(przycisk).toBeFocused();
  await page.keyboard.press('Enter');
  const panel = panelMebla(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Mebel: obrót')).toBeVisible();
  await expect(panel.getByLabel('Kolor mebla')).toBeVisible();
  await expect(sekcja(page).getByRole('group', { name: 'Kategoria mebli' })).toBeVisible();
  expect(await meblePiter(page)).toHaveLength(1);
});

test('plik z meblami wczytuje się, a po zaznaczeniu domu działa paleta', async ({ page }) => {
  await wczytaj(page, WZORZEC_MEBLE);
  await page.getByRole('button', { name: 'dom „dom-1”' }).click();
  await expect(sekcja(page)).toBeVisible();
  await expect(katalog(page).getByRole('button').first()).toBeVisible();
});

// --- Kolor w 3D (próbka piksela, jak w wykonczenia-panel / wykonczenia-3d) ------------------------

const WZORZEC_3D = readFileSync(
  new URL('../wzorcowe/wykonczenia-3d.planer.json', import.meta.url),
  'utf8',
);
interface Hak {
  kamera: { pozycja: number[] };
  ekranZMm(x: number, y: number, h: number): [number, number] | null;
}
type OknoZHakiem = { __scena?: Hak };
const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });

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

async function piksel(page: Page, [x, y]: [number, number]): Promise<[number, number, number]> {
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

test('zmiana koloru dywanu w panelu jest widoczna w 3D (próbka piksela); Cofnij wraca', async ({
  page,
}) => {
  await wczytaj(page, WZORZEC_3D);
  await expect(pokoje(page)).toHaveCount(2);
  await pokoje(page).first().click(); // prawy pokój parteru, bez nadpisania
  await panelPokoju(page).getByLabel('Funkcja pomieszczenia').selectOption('living');
  await sekcja(page).getByLabel('Szukaj mebla').fill('dywan');
  await katalog(page)
    .getByRole('button', { name: /Dywan 200/ })
    .click();
  await expect(panelMebla(page)).toBeVisible();

  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  const plik = JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as {
    objects: { id: string; pos?: number[]; floors?: { furniture: MebelPliku[] }[] }[];
  };
  const dom = plik.objects.find((o) => o.id === 'dom-1');
  const dywan = dom?.floors?.[0]?.furniture[0];
  if (!dom?.pos || !dywan) throw new Error('Brak dywanu w pliku');
  const srodek: [number, number] = [
    (dom.pos[0] ?? 0) + (dywan.pos[0] ?? 0) + (dywan.size[0] ?? 0) / 2,
    (dom.pos[1] ?? 0) + (dywan.pos[1] ?? 0) + (dywan.size[1] ?? 0) / 2,
  ];
  const probka = async () => {
    const p = await page.evaluate(
      ([a, b]) =>
        (window as unknown as OknoZHakiem).__scena?.ekranZMm(a as number, b as number, 20),
      srodek,
    );
    expect(p, 'dywan widoczny na płótnie').not.toBeNull();
    return piksel(page, p as [number, number]);
  };

  await widokZGory(page);
  const przed = await probka();
  expect(przed[0]).toBeLessThan(przed[1] * 1.6 + 1); // domyślny dywan nie jest czerwony

  await przycisk(page, '2D').click();
  await panelMebla(page).getByLabel('Kolor mebla').fill('#d02020');
  await widokZGory(page);
  const czerwony = await probka();
  expect(czerwony[0]).toBeGreaterThan(czerwony[1] * 1.6);
  // Zielony kanał wyraźnie spada względem koloru domyślnego (tapicerka pokryta teksturą/światłem).
  expect(przed[1] - czerwony[1]).toBeGreaterThan(40);

  await przycisk(page, '2D').click();
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await widokZGory(page);
  const po = await probka();
  expect(po[0]).toBeLessThan(po[1] * 1.6 + 1);
});

test('klik w mebel w 3D zaznacza mebel i pokazuje jego panel (E15-02d)', async ({ page }) => {
  await wczytaj(page, WZORZEC_3D);
  await expect(pokoje(page)).toHaveCount(2);
  await pokoje(page).first().click();
  await panelPokoju(page).getByLabel('Funkcja pomieszczenia').selectOption('living');
  await sekcja(page).getByLabel('Szukaj mebla').fill('sofa trzy');
  await katalog(page)
    .getByRole('button', { name: /Sofa trzyosobowa/ })
    .click();
  await expect(panelMebla(page)).toBeVisible();

  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  const plik = JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as {
    objects: { id: string; pos?: number[]; floors?: { furniture: MebelPliku[] }[] }[];
  };
  const dom = plik.objects.find((o) => o.id === 'dom-1');
  const sofa = dom?.floors?.[0]?.furniture[0];
  if (!dom?.pos || !sofa) throw new Error('Brak sofy w pliku');
  const srodek: [number, number] = [
    (dom.pos[0] ?? 0) + (sofa.pos[0] ?? 0) + (sofa.size[0] ?? 0) / 2,
    (dom.pos[1] ?? 0) + (sofa.pos[1] ?? 0) + (sofa.size[1] ?? 0) / 2,
  ];

  // Odznaczenie (Esc) — panel mebla znika; potem klik w siedzisko sofy w widoku z góry (dywan jest
  // za cienki — trafienie wygrywa posadzka).
  await page.keyboard.press('Escape');
  await expect(panelMebla(page)).toBeHidden();
  await widokZGory(page);
  const p = await page.evaluate(
    ([a, b]) => (window as unknown as OknoZHakiem).__scena?.ekranZMm(a as number, b as number, 450),
    srodek,
  );
  expect(p, 'sofa widoczna na płótnie').not.toBeNull();
  await page.mouse.click((p as [number, number])[0], (p as [number, number])[1]);
  await przycisk(page, '2D').click();
  await expect(panelMebla(page)).toBeVisible();
  await expect(panelMebla(page)).toContainText('Sofa');
});
