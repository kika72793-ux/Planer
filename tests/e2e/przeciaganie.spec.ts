import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

async function projektZPliku(page: Page) {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8'));
}

async function srodekDomu(page: Page) {
  const box = await page
    .locator('[data-testid="obiekt"][data-id="dom-1"] [data-testid="obrys-obiektu"]')
    .boundingBox();
  const rzut = await page.getByTestId('rzut').boundingBox();
  if (!box || !rzut) throw new Error('brak domu');
  // Środek widocznej części domu (przy dużym przybliżeniu dom wychodzi poza ekran).
  const x0 = Math.max(box.x, rzut.x);
  const x1 = Math.min(box.x + box.width, rzut.x + rzut.width);
  const y0 = Math.max(box.y, rzut.y);
  const y1 = Math.min(box.y + box.height, rzut.y + rzut.height);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}

/** Największe przybliżenie (1 cm = 100 px) wokół środka domu. */
async function przyblizNaDom(page: Page) {
  for (let i = 0; i < 40; i++) {
    const s = await srodekDomu(page);
    await page.mouse.move(s.x, s.y);
    await page.mouse.wheel(0, -800);
    if ((await page.getByTestId('rzut').getAttribute('data-skala')) === '10') return;
  }
  throw new Error('nie osiągnięto największego przybliżenia');
}

async function przeciagnij(page: Page, od: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(od.x, od.y);
  await page.mouse.down();
  // Wiele kroków — jedna operacja na całe przeciągnięcie.
  await page.mouse.move(od.x + dx, od.y + dy, { steps: 12 });
  await page.mouse.up();
}

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(isMobile, 'przeciąganie myszą z Shiftem tylko na komputerze');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('kryterium E2-05: przesunięcie o 1 cm (Shift) zmienia pozycję w JSON dokładnie o 10 mm; jedna operacja', async ({
  page,
}) => {
  await przyblizNaDom(page);
  await page.keyboard.down('Shift');
  await przeciagnij(page, await srodekDomu(page), 100, 0); // 100 px = 10 mm
  await page.keyboard.up('Shift');
  await expect(page.getByText('zmian w historii: 1')).toBeVisible();
  const p = await projektZPliku(page);
  expect(p.objects[0].pos).toEqual([5410, 12_000]);
  expect(p.history).toHaveLength(1);
  expect(p.history[0].op).toEqual({ type: 'move', id: 'dom-1', to: [5410, 12_000] });
  // Cofnij przywraca położenie jedną operacją.
  await page.getByRole('button', { name: 'Cofnij' }).click();
  expect((await projektZPliku(page)).objects[0].pos).toEqual([5400, 12_000]);
});

test('bez Shifta przesunięcie po siatce 5 cm: 3 cm w dół → 5 cm', async ({ page }) => {
  await przyblizNaDom(page);
  await przeciagnij(page, await srodekDomu(page), 0, 300); // 30 mm w dół ekranu = −y
  const p = await projektZPliku(page);
  expect(p.objects[0].pos).toEqual([5400, 11_950]);
  expect(p.history).toHaveLength(1);
});

test('kliknięcie bez ruchu nie tworzy operacji; obiekt zostaje zaznaczony', async ({ page }) => {
  const s = await srodekDomu(page);
  await page.mouse.click(s.x, s.y);
  await expect(page.locator('[data-id="dom-1"]')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(page.getByText('zmian w historii: 0')).toBeVisible();
});

test('obrót uchwytem: podgląd kąta, jedna operacja, wynik w pełnych stopniach lub do granicy', async ({
  page,
}) => {
  const s = await srodekDomu(page);
  await page.mouse.click(s.x, s.y);
  const uchwyt = await page.getByTestId('uchwyt-obrotu').locator('circle').boundingBox();
  if (!uchwyt) throw new Error('brak uchwytu obrotu');
  const u = { x: uchwyt.x + uchwyt.width / 2, y: uchwyt.y + uchwyt.height / 2 };
  await page.mouse.move(u.x, u.y);
  await page.mouse.down();
  await page.mouse.move(u.x - 60, u.y + 25, { steps: 8 });
  await expect(page.getByTestId('kat-obrotu')).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText('zmian w historii: 1')).toBeVisible();
  const p = await projektZPliku(page);
  const rot = p.objects[0].rot;
  expect(rot).toBeGreaterThan(0);
  expect(rot % 100).toBe(0);
  expect(p.history[0].op).toEqual({ type: 'rotate', id: 'dom-1', rot });
});

test('obrót blisko kierunku granicy przyciąga do niego (dom równoległy do boku)', async ({
  page,
}) => {
  const s = await srodekDomu(page);
  await page.mouse.click(s.x, s.y);
  const uchwyt = await page.getByTestId('uchwyt-obrotu').locator('circle').boundingBox();
  if (!uchwyt) throw new Error('brak uchwytu obrotu');
  const u = { x: uchwyt.x + uchwyt.width / 2, y: uchwyt.y + uchwyt.height / 2 };
  await page.mouse.move(u.x, u.y);
  await page.mouse.down();
  // Niewielki ruch w bok — kąt < 3°, przyciąga z powrotem do 0° (bok granicy).
  await page.mouse.move(u.x - 3, u.y, { steps: 3 });
  await page.mouse.move(u.x - 5, u.y, { steps: 2 });
  await expect(page.getByTestId('kat-obrotu')).toHaveAttribute('data-do-granicy', 'true');
  await page.mouse.up();
  await expect(page.getByText('zmian w historii: 0')).toBeVisible();
});

async function otworzWzorzec(page: Page) {
  const wzorzec = readFileSync(
    new URL('../wzorcowe/wszystkie-obiekty.planer.json', import.meta.url),
  );
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'w.planer.json',
    mimeType: 'application/json',
    buffer: wzorzec,
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

test('obrócona altana: przeciągnięcie to jedno move o wielokrotność 5 cm', async ({ page }) => {
  await otworzWzorzec(page);
  const box = await page
    .locator('[data-testid="obiekt"][data-id="altana-1"] [data-testid="obrys-obiektu"]')
    .boundingBox();
  if (!box) throw new Error('brak altany');
  await przeciagnij(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 40, 0);
  const p = await projektZPliku(page);
  const altana = p.objects.find((o: { id: string }) => o.id === 'altana-1');
  expect(p.history).toHaveLength(1);
  expect(p.history[0].op.type).toBe('move');
  expect((altana.pos[0] - 8000) % 50).toBe(0);
  expect(altana.pos[0]).toBeGreaterThan(8000);
});

test('przeciąganie ogrodzenia przesuwa wszystkie punkty jedną operacją setFencePath', async ({
  page,
}) => {
  await otworzWzorzec(page);
  const box = await page.getByTestId('linia-ogrodzenia').boundingBox();
  if (!box) throw new Error('brak ogrodzenia');
  // Lewa krawędź działki — na linii ogrodzenia, w połowie wysokości.
  await przeciagnij(page, { x: box.x + 1, y: box.y + box.height / 2 }, -60, 0);
  const p = await projektZPliku(page);
  expect(p.history).toHaveLength(1);
  const op = p.history[0].op;
  expect(op.type).toBe('setFencePath');
  const przed: [number, number][] = [
    [0, 0],
    [20_800, 0],
    [20_800, 48_100],
    [0, 48_100],
    [0, 0],
  ];
  const [dx, dy] = [op.points[0][0], op.points[0][1]];
  expect(dx).toBeLessThan(0);
  expect(op.points).toEqual(przed.map(([x, y]) => [x + dx, y + dy]));
});

// Recenzja E2-05: Escape, znacznik przyciągnięcia, uchwyt bez ruchu, koło bez uchwytu.
test('Escape w trakcie przeciągania anuluje — projekt bez zmian, zaznaczenie zostaje', async ({
  page,
}) => {
  const s = await srodekDomu(page);
  await page.mouse.click(s.x, s.y);
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + 80, s.y, { steps: 5 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByText('zmian w historii: 0')).toBeVisible();
  await expect(page.locator('[data-id="dom-1"]')).toHaveAttribute('data-zaznaczony', 'true');
});

test('znacznik przyciągnięcia przy narożniku działki w trakcie przeciągania', async ({ page }) => {
  // Narożnik domu (5400, 12 000) przeciągamy w stronę narożnika działki (0, 0).
  const dom = await page
    .locator('[data-testid="obiekt"][data-id="dom-1"] [data-testid="obrys-obiektu"]')
    .boundingBox();
  const dzialka = await page.getByTestId('dzialka').boundingBox();
  if (!dom || !dzialka) throw new Error('brak geometrii');
  const s = await srodekDomu(page);
  const dx = dzialka.x - dom.x + 2;
  const dy = dzialka.y + dzialka.height - (dom.y + dom.height) - 2;
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + dx, s.y + dy, { steps: 10 });
  await expect(page.getByTestId('przyciagniecie')).toHaveAttribute('data-rodzaj', 'naroznik');
  await page.mouse.up();
  const p = await projektZPliku(page);
  expect(p.objects[0].pos).toEqual([0, 0]);
});

test('kliknięcie w uchwyt obrotu bez ruchu — bez operacji; studnia nie ma uchwytu', async ({
  page,
}) => {
  const s = await srodekDomu(page);
  await page.mouse.click(s.x, s.y);
  const uchwyt = await page.getByTestId('uchwyt-obrotu').locator('circle').boundingBox();
  if (!uchwyt) throw new Error('brak uchwytu');
  await page.mouse.click(uchwyt.x + uchwyt.width / 2, uchwyt.y + uchwyt.height / 2);
  await expect(page.getByText('zmian w historii: 0')).toBeVisible();
  await expect(page.locator('[data-id="dom-1"]')).toHaveAttribute('data-zaznaczony', 'true');
  await otworzWzorzec(page);
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="studnia-1"]').click();
  await expect(page.getByTestId('uchwyt-obrotu')).toHaveCount(0);
});
