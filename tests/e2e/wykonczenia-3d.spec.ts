import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

/*
 * E13-04c — wykończenia pokojów w 3D (wzorzec `wykonczenia-3d`): parter — lewy pokój z nadpisaniem
 * (podłoga „deska-dab” w kolorze #d02020), prawy bez nadpisania (panele laminowane #c8a678); piętro —
 * podłoga z nieznanego materiału (wygląd domyślny + ostrzeżenie). Kolor sprawdzamy w haku
 * `__scena.wykonczenia` i próbką piksela z widoku z góry („Pokaż do: Parter”); zmianę funkcji pokoju
 * w panelu (jedna operacja `setRoom`) cofa jedno „Cofnij”.
 */

const WZORZEC = readFileSync(
  new URL('../wzorcowe/wykonczenia-3d.planer.json', import.meta.url),
  'utf8',
);
const KATALOG = JSON.parse(
  readFileSync(new URL('../../dane/wnetrza/wykonczenia.json', import.meta.url), 'utf8'),
) as {
  pozycje: { id: string; kolor: string }[];
  domyslne: Record<string, { floor: string }>;
};
const kolorKatalogu = (id: string) => KATALOG.pozycje.find((p) => p.id === id)?.kolor;

interface Pokoj {
  kondygnacja: string;
  klucz: string;
  nazwa: string;
  kolorPodlogi: string;
  podloga: { kolor: string; material: string | null; rodzaj: string };
  ostrzezenia: string[];
}
interface Hak {
  klatki: { numer: number }[];
  kamera: { pozycja: number[] };
  wykonczenia: { wlaczone: boolean; pokoje: Pokoj[] };
  ekranZMm(x: number, y: number, h: number): [number, number] | null;
  ustawPoziom(n: number): void;
}
type OknoZHakiem = { __scena?: Hak };

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });

async function wczytaj(page: Page, projekt = WZORZEC) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wykonczenia.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(projekt),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

const pokoje = (page: Page) =>
  page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.wykonczenia.pokoje ?? []);

async function wejdzW3d(page: Page) {
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as OknoZHakiem).__scena !== undefined);
}

/** Kamera przestała się ruszać (dopasowanie widoku po wczytaniu może jeszcze ją przesuwać). */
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

/** „Pokaż do: Parter” i widok z góry (przeciągnięcie orbity w dół do ograniczenia kąta). */
async function widokZGory(page: Page) {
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
  // Pozycja kamery nad celem: prawie pionowo (nachylenie wyraźnie ponad 70°).
  const k = await page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.kamera);
  expect(k?.pozycja[1] ?? 0).toBeGreaterThan(15);
}

/** Kolor piksela (R, G, B) w punkcie strony — 1 × 1 px z zrzutu PNG (bez zależności od dekodera). */
async function piksel(page: Page, [x, y]: [number, number]): Promise<[number, number, number]> {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  const kanaly = png[25] === 6 ? 4 : 3; // typ koloru z IHDR: 6 = RGBA, 2 = RGB
  const dane: Buffer[] = [];
  for (let i = 8; i < png.length;) {
    const dl = png.readUInt32BE(i);
    if (png.toString('ascii', i + 4, i + 8) === 'IDAT') dane.push(png.subarray(i + 8, i + 8 + dl));
    i += 12 + dl;
  }
  const surowe = inflateSync(Buffer.concat(dane));
  return [surowe[1] as number, surowe[2] as number, surowe[3] as number].slice(0, kanaly) as [
    number,
    number,
    number,
  ];
}

/** Punkt działki na posadzce parteru (mm): środek lewego i prawego pokoju. */
const LEWY: [number, number] = [7000, 14000];
const PRAWY: [number, number] = [12000, 15000];

async function pikselPokoju(page: Page, [x, y]: [number, number]) {
  const p = await page.evaluate(
    ([a, b]) => (window as unknown as OknoZHakiem).__scena?.ekranZMm(a as number, b as number, 10),
    [x, y],
  );
  expect(p, 'punkt posadzki widoczny na płótnie').not.toBeNull();
  return piksel(page, p as [number, number]);
}

test('hak: kolor i materiał podłogi z projektu, domyślne wykończenie bez nadpisania', async ({
  page,
}) => {
  await wczytaj(page);
  await wejdzW3d(page);
  await expect.poll(async () => (await pokoje(page)).length).toBe(3);
  const lista = await pokoje(page);
  const lewy = lista.find((p) => p.klucz === 'pokoj-lewy');
  expect(lewy).toMatchObject({
    kolorPodlogi: '#d02020',
    podloga: { material: 'deska-dab', rodzaj: 'drewno' },
    ostrzezenia: [],
  });
  const prawy = lista.find((p) => p.kondygnacja === 'dom-1-parter' && p.klucz !== 'pokoj-lewy');
  expect(prawy?.podloga.material).toBe('panele-laminowane');
  expect(prawy?.kolorPodlogi).toBe(kolorKatalogu('panele-laminowane'));
});

test('nieznany materiał → wygląd domyślny funkcji pokoju i ostrzeżenie', async ({ page }) => {
  await wczytaj(page);
  await wejdzW3d(page);
  await expect.poll(async () => (await pokoje(page)).length).toBe(3);
  const pietro = (await pokoje(page)).find((p) => p.klucz === 'pokoj-pietro');
  expect(pietro?.podloga.material).toBeNull();
  expect(pietro?.kolorPodlogi).toBe(kolorKatalogu(KATALOG.domyslne['office']?.floor ?? ''));
  expect(pietro?.ostrzezenia).toHaveLength(1);
  expect(pietro?.ostrzezenia[0]).toContain('parkiet-nieistniejacy');
});

test('wyłącznik: poziom jakości 4 nie rysuje wykończeń (hak: wlaczone = false, bez pokoi)', async ({
  page,
}) => {
  await wczytaj(page);
  await wejdzW3d(page);
  await expect.poll(async () => (await pokoje(page)).length).toBe(3);
  await page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.ustawPoziom(4));
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.wykonczenia.wlaczone),
    )
    .toBe(false);
  expect(await pokoje(page)).toEqual([]);
});

test('widok z góry: czerwona podłoga lewego pokoju; zmiana funkcji prawego (setRoom) zmienia jego kolor, Cofnij wraca', async ({
  page,
}) => {
  await wczytaj(page);
  await wejdzW3d(page);
  await widokZGory(page);

  const czerwony = await pikselPokoju(page, LEWY);
  expect(czerwony[0]).toBeGreaterThan(czerwony[1] * 1.6);
  expect(czerwony[0]).toBeGreaterThan(czerwony[2] * 1.6);
  const panele = await pikselPokoju(page, PRAWY);
  // Panele laminowane (#c8a678): ciepły beż — czerwień nad niebieskim (po tone mappingu AgX różnica jest mała).
  expect(panele[0] - panele[2]).toBeGreaterThan(0);

  // Jedna operacja: funkcja pokoju „Kuchnia” (domyślna podłoga: płytki gresowe jasne #d9d6cf).
  await przycisk(page, '2D').click();
  await page.getByTestId('pokoj').first().click();
  const panel = page.getByTestId('panel-pomieszczen');
  await expect(panel.getByLabel('Nazwa pomieszczenia')).toHaveValue('Pomieszczenie 1');
  await panel.getByLabel('Funkcja pomieszczenia').selectOption('kitchen');
  await expect(panel.getByLabel('Nazwa pomieszczenia')).toHaveValue('Kuchnia');

  await wejdzW3d(page);
  await expect
    .poll(async () => (await pokoje(page)).find((p) => p.nazwa === 'Kuchnia')?.podloga.material)
    .toBe('plytki-gres-jasne');
  await widokZGory(page);
  const jasne = await pikselPokoju(page, PRAWY);
  expect(jasne[0] - jasne[2]).toBeLessThan(0); // chłodny szary zamiast ciepłego beżu
  expect(jasne[0]).not.toBe(panele[0]);
  // Lewy pokój bez zmian.
  const wciazCzerwony = await pikselPokoju(page, LEWY);
  expect(wciazCzerwony[0]).toBeGreaterThan(wciazCzerwony[1] * 1.6);

  // Jedno „Cofnij” przywraca panele.
  await przycisk(page, '2D').click();
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await wejdzW3d(page);
  await expect
    .poll(async () => (await pokoje(page)).some((p) => p.nazwa === 'Kuchnia'))
    .toBe(false);
  await widokZGory(page);
  const znowuPanele = await pikselPokoju(page, PRAWY);
  expect(znowuPanele[0] - znowuPanele[2]).toBeGreaterThan(0);
});
