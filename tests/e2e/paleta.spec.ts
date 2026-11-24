import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

const WZORZEC = readFileSync(
  new URL('../wzorcowe/wszystkie-obiekty.planer.json', import.meta.url),
  'utf8',
);

interface ObiektPliku {
  id: string;
  type: string;
  pos?: [number, number];
  size?: [number, number];
  points?: [number, number][];
  capacity?: number;
}
interface Zapisany {
  objects: ObiektPliku[];
  history: { op: { type: string; ops?: { type: string }[] } }[];
  dimensions: { id: string; a: [number, number]; b: [number, number] }[];
}

/** Typ → [id nowego obiektu w pustym projekcie demo, rozmiar, nazwa w palecie]. */
const PALETA: Record<string, { id: string; nazwa: string; size?: [number, number] }> = {
  house: { id: 'dom-2', nazwa: 'dom', size: [10_000, 10_000] },
  garage: { id: 'garaz-1', nazwa: 'garaż', size: [3000, 6000] },
  outbuilding: { id: 'gospodarczy-1', nazwa: 'budynek gospodarczy', size: [3000, 4000] },
  carport: { id: 'wiata-1', nazwa: 'wiata', size: [3000, 5000] },
  gazebo: { id: 'altana-1', nazwa: 'altana', size: [3000, 3000] },
  terrace: { id: 'taras-1', nazwa: 'taras', size: [4000, 3000] },
  driveway: { id: 'podjazd-1', nazwa: 'podjazd', size: [3000, 6000] },
  parking: { id: 'postoj-1', nazwa: 'miejsce postojowe', size: [2500, 5000] },
  septic: { id: 'szambo-1', nazwa: 'szambo', size: [2000, 3000] },
  well: { id: 'studnia-1', nazwa: 'studnia', size: [1000, 1000] },
  tree: { id: 'drzewo-1', nazwa: 'drzewo', size: [4000, 4000] },
  shrub: { id: 'krzew-1', nazwa: 'krzew', size: [1500, 1500] },
  fence: { id: 'ogrodzenie-1', nazwa: 'ogrodzenie' },
  partition: { id: 'sciana-1', nazwa: 'ściana działowa' },
};

const panel = (page: Page) => page.getByTestId('panel-obiektu');
const rzut = (page: Page) => page.getByTestId('rzut');
const dodaj = (page: Page, nazwa: string) => page.getByRole('button', { name: `Dodaj: ${nazwa}` });
const schowek = (page: Page) => page.getByRole('region', { name: 'Schowek i zaznaczanie' });
// E23-26: przycisk listy obiektów nazywa się „dom”/„garaż 2” (bez id) — lokator po `data-obiekt-id`.
const naListe = (page: Page, id: string) =>
  page.locator(`[aria-label="Obiekty"] [data-obiekt-id="${id}"]`);

async function zapisz(page: Page): Promise<Zapisany> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as Zapisany;
}

async function otworz(page: Page, tekst: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wzorzec.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tekst),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function srodekObiektu(page: Page, id: string) {
  const box = await page
    .locator(`[data-testid="obiekt"][data-id="${id}"] [data-testid="obrys-obiektu"]`)
    .boundingBox();
  if (!box) throw new Error(`brak obrysu ${id}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const obiekt = (page: Page, id: string) => page.locator(`[data-testid="obiekt"][data-id="${id}"]`);
const historia = (page: Page, n: number) => page.getByText(`zmian w historii: ${n}`);
const zaznaczone = (page: Page) => page.locator('[data-testid="obiekt"][data-zaznaczony]');

/** Ctrl+<klawisz> — działa tak samo w obu profilach (skróty nasłuchują na oknie). */
async function ctrl(page: Page, klawisz: string) {
  await page.keyboard.press(`Control+${klawisz}`);
}

/** Klik na rzucie z Shiftem (zaznaczanie wielu). */
async function shiftKlik(page: Page, id: string) {
  const s = await srodekObiektu(page, id);
  await page.keyboard.down('Shift');
  await page.mouse.click(s.x, s.y);
  await page.keyboard.up('Shift');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('kryterium E2-09: jedno kliknięcie „Dodaj: garaż” dodaje garaż 3×6 m, zaznaczony, jedna zmiana', async ({
  page,
}) => {
  await expect(historia(page, 0)).toBeVisible();
  await dodaj(page, 'garaż').click();
  await expect(historia(page, 1)).toBeVisible();
  await expect(obiekt(page, 'garaz-1')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(zaznaczone(page)).toHaveCount(1);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toContainText('garaż', { ignoreCase: true });
  await expect(panel(page).getByLabel('Szerokość', { exact: true })).toHaveValue('3,00 m');
  await expect(panel(page).getByLabel('Głębokość', { exact: true })).toHaveValue('6,00 m');
  const p = await zapisz(page);
  expect(p.history).toHaveLength(1);
  expect(p.history[0]?.op.type).toBe('addObject');
  const garaz = p.objects.find((o) => o.id === 'garaz-1');
  expect(garaz).toMatchObject({ type: 'garage', size: [3000, 6000] });
  expect(p.objects).toHaveLength(2);
  // Obiekt leży w środku działki (20,8 × 48,1 m), wyśrodkowany co do siatki 10 cm.
  const [x, y] = garaz?.pos ?? [0, 0];
  expect(Math.abs(x + 1500 - 10_400)).toBeLessThanOrEqual(100);
  expect(Math.abs(y + 3000 - 24_050)).toBeLessThanOrEqual(100);
  expect(x % 100).toBe(0);
  expect(y % 100).toBe(0);
});

test('Ctrl+Z cofa dodanie z palety jednym krokiem', async ({ page }) => {
  await dodaj(page, 'wiata').click();
  await expect(obiekt(page, 'wiata-1')).toHaveCount(1);
  await ctrl(page, 'z');
  await expect(obiekt(page, 'wiata-1')).toHaveCount(0);
  await expect(historia(page, 0)).toBeVisible();
  await ctrl(page, 'y');
  await expect(obiekt(page, 'wiata-1')).toHaveCount(1);
});

for (const [typ, opis] of Object.entries(PALETA)) {
  test(`paleta: „Dodaj: ${opis.nazwa}” dodaje obiekt typu ${typ} z typowymi wymiarami`, async ({
    page,
  }) => {
    await dodaj(page, opis.nazwa).click();
    const nowy = obiekt(page, opis.id);
    await expect(nowy).toHaveCount(1);
    await expect(nowy).toHaveAttribute('data-typ', typ);
    await expect(nowy).toHaveAttribute('data-zaznaczony', 'true');
    const p = await zapisz(page);
    const o = p.objects.find((x) => x.id === opis.id);
    expect(o?.type).toBe(typ);
    if (opis.size) expect(o?.size).toEqual(opis.size);
    if (typ === 'septic') expect(o?.capacity).toBe(10_000);
    if (typ === 'fence') {
      expect(o?.points?.length).toBe(2);
      const [a, b] = o?.points ?? [];
      expect((b?.[0] ?? 0) - (a?.[0] ?? 0)).toBe(10_000);
    }
    if (typ === 'partition') {
      const [a, b] = o?.points ?? [];
      expect((b?.[0] ?? 0) - (a?.[0] ?? 0)).toBe(4000);
    }
    expect(p.history).toHaveLength(1);
  });
}

test('paleta pokazuje typowe wymiary: wiata 3,00 × 5,00 m, szambo 10 m³, dom 10,00 × 10,00 m', async ({
  page,
}) => {
  const p = page.getByRole('region', { name: 'Paleta obiektów' });
  await expect(p).toBeVisible();
  await expect(dodaj(page, 'wiata')).toContainText('3,00 × 5,00 m');
  await expect(dodaj(page, 'szambo')).toContainText('10 m³');
  await expect(dodaj(page, 'dom')).toContainText('10,00 × 10,00 m');
  await expect(dodaj(page, 'garaż')).toContainText('3,00 × 6,00 m');
  await expect(dodaj(page, 'garaż')).toHaveAttribute('draggable', 'true');
  await expect(dodaj(page, 'ogrodzenie')).toContainText('10,00 m');
  await expect(dodaj(page, 'szambo')).toContainText('2,00 × 3,00 m, 10 m³');
});

test('nazwa przycisku palety zawiera typ i wymiary (czytnik ekranu nie traci wymiarów)', async ({
  page,
}) => {
  await expect(dodaj(page, 'garaż')).toHaveAccessibleName(/^Dodaj: garaż\s+3,00 × 6,00 m$/);
  await expect(dodaj(page, 'szambo')).toHaveAccessibleName(
    /^Dodaj: szambo \/ oczyszczalnia\s+2,00 × 3,00 m, 10 m³$/,
  );
});

test('kolejne kliknięcia dają różne identyfikatory', async ({ page }) => {
  await dodaj(page, 'garaż').click();
  await dodaj(page, 'garaż').click();
  await expect(obiekt(page, 'garaz-1')).toHaveCount(1);
  await expect(obiekt(page, 'garaz-2')).toHaveCount(1);
  await expect(obiekt(page, 'garaz-2')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(obiekt(page, 'garaz-1')).not.toHaveAttribute('data-zaznaczony');
  await expect(historia(page, 2)).toBeVisible();
});

test('kryterium E2-09: przeciągnięcie elementu palety na rzut dodaje obiekt w miejscu upuszczenia', async ({
  page,
}) => {
  const rz = await rzut(page).boundingBox();
  if (!rz) throw new Error('brak rzutu');
  // Punkt upuszczenia: lewa-dolna część widoku (nad rzutem; wolna od panelu na telefonie).
  const cel = { x: rz.width * 0.5, y: rz.height * 0.25 };
  await page.mouse.move(0, 0); // neutralny start
  await dodaj(page, 'garaż').dragTo(rzut(page), { targetPosition: cel });
  await expect(obiekt(page, 'garaz-1')).toHaveCount(1);
  await expect(obiekt(page, 'garaz-1')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(historia(page, 1)).toBeVisible();

  // Przeliczenie ekran → mm na podstawie istniejącego domu (środek [10400; 17000], y rośnie w górę).
  const skala = Number(await rzut(page).getAttribute('data-skala'));
  const dom = await srodekObiektu(page, 'dom-1');
  const rzutPo = await rzut(page).boundingBox();
  if (!rzutPo) throw new Error('brak rzutu');
  const upuszczenie = { x: rzutPo.x + cel.x, y: rzutPo.y + cel.y };
  const oczekiwany = [
    10_400 + (upuszczenie.x - dom.x) / skala,
    17_000 - (upuszczenie.y - dom.y) / skala,
  ];
  const p = await zapisz(page);
  const g = p.objects.find((o) => o.id === 'garaz-1');
  const [sx, sy] = [(g?.pos?.[0] ?? 0) + 1500, (g?.pos?.[1] ?? 0) + 3000];
  const [ox, oy] = oczekiwany as [number, number];
  // Siatka 10 cm (±5 cm) plus ±1 px niedokładności obrysu.
  const tol = 100 + 2 / skala;
  expect(Math.abs(sx - ox)).toBeLessThanOrEqual(tol);
  expect(Math.abs(sy - oy)).toBeLessThanOrEqual(tol);
  // Inny punkt upuszczenia → inna pozycja (nie środek działki).
  expect(Math.abs(sy - 24_050)).toBeGreaterThan(500);
  expect(p.history).toHaveLength(1);
});

test('przeciągnięcie palety w dwa różne miejsca daje dwa różne położenia', async ({ page }) => {
  const rz = await rzut(page).boundingBox();
  if (!rz) throw new Error('brak rzutu');
  await dodaj(page, 'studnia').dragTo(rzut(page), {
    targetPosition: { x: rz.width * 0.3, y: rz.height * 0.2 },
  });
  await dodaj(page, 'studnia').dragTo(rzut(page), {
    targetPosition: { x: rz.width * 0.7, y: rz.height * 0.2 },
  });
  await expect(obiekt(page, 'studnia-2')).toHaveCount(1);
  const p = await zapisz(page);
  const a = p.objects.find((o) => o.id === 'studnia-1')?.pos ?? [0, 0];
  const b = p.objects.find((o) => o.id === 'studnia-2')?.pos ?? [0, 0];
  expect(b[0]).toBeGreaterThan(a[0]);
  expect(Math.abs(b[1] - a[1])).toBeLessThanOrEqual(100);
});

test('pomoc: „Skróty” pokazuje sekcję „Skróty klawiaturowe” ze wszystkimi skrótami', async ({
  page,
}) => {
  const sekcja = page.getByRole('region', { name: 'Skróty klawiaturowe' });
  await expect(sekcja).toHaveCount(0);
  await klikNaglowka(page, 'Skróty');
  await expect(sekcja).toBeVisible();
  await expect(sekcja.getByRole('heading', { name: 'Skróty klawiaturowe' })).toBeVisible();
  for (const klawisze of [
    'Ctrl/⌘ + Z',
    'Ctrl/⌘ + Shift + Z, Ctrl/⌘ + Y',
    'Ctrl/⌘ + C',
    'Ctrl/⌘ + V',
    'Ctrl/⌘ + D',
    'Ctrl/⌘ + A',
    'Delete, Backspace',
    'Shift + kliknięcie',
    'Esc',
  ]) {
    await expect(sekcja.locator('kbd', { hasText: klawisze }).first()).toBeVisible();
  }
  await expect(sekcja).toContainText('kopiuj');
  await expect(sekcja).toContainText('wklej');
  await expect(sekcja).toContainText('powiel');
  await expect(sekcja).toContainText('zaznacz wszystkie');
  await expect(sekcja).toContainText('usuń zaznaczone');
  await sekcja.getByRole('button', { name: 'Zamknij' }).click();
  await expect(sekcja).toHaveCount(0);
});

test('każdy skrót opisany w pomocy faktycznie działa (Ctrl+A/C/V/D, Delete, Backspace, Esc, Ctrl+Z/Y)', async ({
  page,
}) => {
  await otworz(page, WZORZEC);
  const wszystkie = page.getByTestId('obiekt');
  await expect(wszystkie).toHaveCount(11);
  await klikNaglowka(page, 'Skróty');
  await expect(page.getByRole('region', { name: 'Skróty klawiaturowe' })).toBeVisible();

  // Ctrl+A — zaznacz wszystkie.
  await ctrl(page, 'a');
  await expect(zaznaczone(page)).toHaveCount(11);
  await expect(page.getByTestId('liczba-zaznaczonych')).toContainText('11');
  // Esc — odznacz.
  await page.keyboard.press('Escape');
  await expect(zaznaczone(page)).toHaveCount(0);

  // Zaznacz z listy, Ctrl+C / Ctrl+V — kopia (pozostaje zaznaczona).
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="garaz-1"]').click();
  await ctrl(page, 'c');
  await ctrl(page, 'v');
  await expect(wszystkie).toHaveCount(12);
  await expect(obiekt(page, 'garaz-2')).toHaveAttribute('data-zaznaczony', 'true');
  // Ctrl+D — powiel.
  await ctrl(page, 'd');
  await expect(wszystkie).toHaveCount(13);
  await expect(obiekt(page, 'garaz-3')).toHaveAttribute('data-zaznaczony', 'true');
  // Delete — usuń zaznaczone.
  await page.keyboard.press('Delete');
  await expect(wszystkie).toHaveCount(12);
  await expect(obiekt(page, 'garaz-3')).toHaveCount(0);
  // Backspace — też usuwa.
  await page.keyboard.press('Backspace');
  // Zaznaczenie zostało zerowe po Delete — nic się nie dzieje.
  await expect(wszystkie).toHaveCount(12);
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="garaz-2"]').click();
  await page.keyboard.press('Backspace');
  await expect(wszystkie).toHaveCount(11);
  // Ctrl+Z i Ctrl+Y / Ctrl+Shift+Z.
  await ctrl(page, 'z');
  await expect(wszystkie).toHaveCount(12);
  await ctrl(page, 'y');
  await expect(wszystkie).toHaveCount(11);
  await ctrl(page, 'z');
  await expect(wszystkie).toHaveCount(12);
  await page.keyboard.press('Control+Shift+Z');
  await expect(wszystkie).toHaveCount(11);
});

test('Shift+kliknięcie na rzucie dodaje do zaznaczenia i usuwa z niego', async ({ page }) => {
  await otworz(page, WZORZEC);
  const g = await srodekObiektu(page, 'garaz-1');
  await page.mouse.click(g.x, g.y);
  await expect(zaznaczone(page)).toHaveCount(1);
  await expect(page.getByTestId('liczba-zaznaczonych')).toHaveCount(0);
  await shiftKlik(page, 'studnia-1');
  await expect(zaznaczone(page)).toHaveCount(2);
  await expect(page.getByTestId('liczba-zaznaczonych')).toContainText('2');
  await shiftKlik(page, 'dom-1');
  await expect(zaznaczone(page)).toHaveCount(3);
  await expect(page.getByTestId('liczba-zaznaczonych')).toContainText('3');
  // Ponowne Shift+kliknięcie usuwa z zaznaczenia.
  await shiftKlik(page, 'studnia-1');
  await expect(zaznaczone(page)).toHaveCount(2);
  await expect(obiekt(page, 'studnia-1')).not.toHaveAttribute('data-zaznaczony');
  // Zwykłe kliknięcie zostawia jeden.
  const d = await srodekObiektu(page, 'dom-1');
  await page.mouse.click(d.x, d.y);
  await expect(zaznaczone(page)).toHaveCount(1);
  await expect(page.getByTestId('liczba-zaznaczonych')).toHaveCount(0);
  // Esc odznacza wszystko.
  await shiftKlik(page, 'garaz-1');
  await expect(zaznaczone(page)).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(zaznaczone(page)).toHaveCount(0);
});

test('Ctrl+A zaznacza wszystkie obiekty; sekcja „Zaznaczenie wielu” pokazuje liczbę', async ({
  page,
}) => {
  await otworz(page, WZORZEC);
  await ctrl(page, 'a');
  await expect(zaznaczone(page)).toHaveCount(11);
  const sekcja = page.getByRole('region', { name: 'Zaznaczenie wielu' });
  await expect(sekcja).toBeVisible();
  await expect(page.getByTestId('liczba-zaznaczonych')).toHaveText(/11/);
  await expect(sekcja.getByRole('button', { name: 'Usuń zaznaczone' })).toBeVisible();
  for (const nazwa of ['Zaznacz wiele', 'Kopiuj', 'Wklej', 'Powiel']) {
    await expect(schowek(page).getByRole('button', { name: nazwa, exact: true })).toBeVisible();
  }
});

test('kopiuj i wklej: Ctrl+V dwa razy — kopie przesunięte o 1 m i 2 m, zaznaczone, po jednej zmianie', async ({
  page,
}) => {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await ctrl(page, 'c');
  await expect(historia(page, 0)).toBeVisible();
  await ctrl(page, 'v');
  await expect(obiekt(page, 'dom-2')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(obiekt(page, 'dom-1')).not.toHaveAttribute('data-zaznaczony');
  await expect(zaznaczone(page)).toHaveCount(1);
  await expect(historia(page, 1)).toBeVisible();
  await ctrl(page, 'v');
  await expect(obiekt(page, 'dom-3')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(obiekt(page, 'dom-2')).not.toHaveAttribute('data-zaznaczony');
  await expect(historia(page, 2)).toBeVisible();
  const p = await zapisz(page);
  const pos = (id: string) => p.objects.find((o) => o.id === id)?.pos;
  const [x, y] = pos('dom-1') ?? [0, 0];
  expect(pos('dom-2')).toEqual([x + 1000, y - 1000]);
  expect(pos('dom-3')).toEqual([x + 2000, y - 2000]);
  expect(p.history).toHaveLength(2);
  // Cofnięcie — po jednej wklejce.
  await ctrl(page, 'z');
  await expect(obiekt(page, 'dom-3')).toHaveCount(0);
  await expect(obiekt(page, 'dom-2')).toHaveCount(1);
  await ctrl(page, 'z');
  await expect(obiekt(page, 'dom-2')).toHaveCount(0);
});

test('wklejenie na rzucie jest przesunięte o 1 m w prawo i 1 m w dół (na ekranie)', async ({
  page,
}) => {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await ctrl(page, 'c');
  await ctrl(page, 'v');
  await expect(obiekt(page, 'dom-2')).toHaveCount(1);
  const skala = Number(await rzut(page).getAttribute('data-skala'));
  const a = await srodekObiektu(page, 'dom-1');
  const b = await srodekObiektu(page, 'dom-2');
  expect(b.x - a.x).toBeCloseTo(1000 * skala, 0);
  expect(b.y - a.y).toBeCloseTo(1000 * skala, 0);
});

test('Ctrl+V bez skopiowania nic nie robi; Ctrl+C bez zaznaczenia nie czyści schowka', async ({
  page,
}) => {
  await ctrl(page, 'v');
  await expect(historia(page, 0)).toBeVisible();
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await ctrl(page, 'c');
  await page.keyboard.press('Escape');
  await ctrl(page, 'c'); // nic nie zaznaczone
  await ctrl(page, 'v');
  await expect(obiekt(page, 'dom-2')).toHaveCount(1);
});

test('Ctrl+D powiela zaznaczony obiekt (jedna zmiana, kopia zaznaczona)', async ({ page }) => {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await ctrl(page, 'd');
  await expect(obiekt(page, 'dom-2')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(historia(page, 1)).toBeVisible();
  const p = await zapisz(page);
  expect(p.objects.find((o) => o.id === 'dom-2')?.pos).toEqual([
    (p.objects.find((o) => o.id === 'dom-1')?.pos?.[0] ?? 0) + 1000,
    (p.objects.find((o) => o.id === 'dom-1')?.pos?.[1] ?? 0) - 1000,
  ]);
});

test('wklejenie wielu obiektów to jedna zmiana, a Ctrl+Z cofa je jednym krokiem', async ({
  page,
}) => {
  await otworz(page, WZORZEC);
  const wszystkie = page.getByTestId('obiekt');
  const przed = await zapisz(page);
  await ctrl(page, 'a');
  await ctrl(page, 'c');
  await ctrl(page, 'v');
  await expect(wszystkie).toHaveCount(22);
  // Wklejone są zaznaczone, oryginały nie.
  await expect(zaznaczone(page)).toHaveCount(11);
  await expect(page.getByTestId('liczba-zaznaczonych')).toContainText('11');
  const po = await zapisz(page);
  expect(po.history).toHaveLength(przed.history.length + 1);
  const ostatnia = po.history.at(-1)?.op;
  expect(ostatnia?.type).toBe('batch');
  expect(ostatnia?.ops).toHaveLength(11);
  // Jedno cofnięcie usuwa wszystkie 11 kopii.
  await ctrl(page, 'z');
  await expect(wszystkie).toHaveCount(11);
  await ctrl(page, 'y');
  await expect(wszystkie).toHaveCount(22);
});

test('Delete usuwa wszystkie zaznaczone jedną operacją; Ctrl+Z przywraca je razem', async ({
  page,
}) => {
  await otworz(page, WZORZEC);
  const wszystkie = page.getByTestId('obiekt');
  const przed = await zapisz(page);
  await ctrl(page, 'a');
  await page.keyboard.press('Delete');
  await expect(wszystkie).toHaveCount(0);
  await expect(page.getByTestId('liczba-zaznaczonych')).toHaveCount(0);
  const po = await zapisz(page);
  expect(po.objects).toHaveLength(0);
  expect(po.history).toHaveLength(przed.history.length + 1);
  expect(po.history.at(-1)?.op).toMatchObject({ type: 'batch' });
  await ctrl(page, 'z');
  await expect(wszystkie).toHaveCount(11);
});

test('przyciski „Zaznaczenie wielu”: Kopiuj + Ctrl+V, Powiel, Usuń zaznaczone', async ({
  page,
}) => {
  await otworz(page, WZORZEC);
  const wszystkie = page.getByTestId('obiekt');
  const sekcja = page.getByRole('region', { name: 'Zaznaczenie wielu' });
  await ctrl(page, 'a');
  await schowek(page).getByRole('button', { name: 'Powiel', exact: true }).click();
  await expect(wszystkie).toHaveCount(22);
  await expect(zaznaczone(page)).toHaveCount(11);
  await expect(page.getByTestId('liczba-zaznaczonych')).toContainText('11');
  // Skopiowane przyciskiem i wklejone skrótem.
  await schowek(page).getByRole('button', { name: 'Kopiuj', exact: true }).click();
  await ctrl(page, 'v');
  await expect(wszystkie).toHaveCount(33);
  // Usuń zaznaczone (wklejone 11).
  await sekcja.getByRole('button', { name: 'Usuń zaznaczone' }).click();
  await expect(wszystkie).toHaveCount(22);
  await expect(sekcja).toHaveCount(0);
});

test('skróty nie działają w polu tekstowym: Delete, Ctrl+A, Ctrl+D, Ctrl+V', async ({ page }) => {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  const pole = panel(page).getByLabel('Położenie x');
  await pole.focus();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await ctrl(page, 'd');
  await ctrl(page, 'c');
  await ctrl(page, 'v');
  await expect(obiekt(page, 'dom-1')).toHaveCount(1);
  await expect(page.getByTestId('obiekt')).toHaveCount(1);
  await expect(historia(page, 0)).toBeVisible();
  await expect(pole).toBeFocused();
  // Esc w polu nie odznacza obiektu.
  await page.keyboard.press('Escape');
  await expect(obiekt(page, 'dom-1')).toHaveAttribute('data-zaznaczony', 'true');
});

test('Ctrl+A w polu tekstowym nie zaznacza wszystkich obiektów', async ({ page }) => {
  await otworz(page, WZORZEC);
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await panel(page).getByLabel('Położenie x').focus();
  await ctrl(page, 'a');
  await expect(zaznaczone(page)).toHaveCount(1);
});

test('wymiar ręczny z klawiatury: Punkt A, Punkt B, „Dodaj” zapisuje wymiar w mm', async ({
  page,
}) => {
  const a = page.getByLabel('Punkt A (x;y)');
  const b = page.getByLabel('Punkt B (x;y)');
  await a.fill('2;3');
  await b.fill('6,5;3');
  await page.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(historia(page, 1)).toBeVisible();
  await expect(a).toHaveValue('');
  await expect(b).toHaveValue('');
  const p = await zapisz(page);
  expect(p.dimensions).toHaveLength(1);
  expect(p.dimensions[0]).toMatchObject({ a: [2000, 3000], b: [6500, 3000] });
  expect(p.history.at(-1)?.op.type).toBe('addDimension');
  // Enter w polu też zatwierdza.
  await a.fill('0;0');
  await b.fill('4;0');
  await b.press('Enter');
  const p2 = await zapisz(page);
  expect(p2.dimensions).toHaveLength(2);
  expect(p2.dimensions[1]).toMatchObject({ a: [0, 0], b: [4000, 0] });
});

test('wymiar ręczny z klawiatury: zły wpis pokazuje komunikat i nic nie dodaje', async ({
  page,
}) => {
  const a = page.getByLabel('Punkt A (x;y)');
  const b = page.getByLabel('Punkt B (x;y)');
  await a.fill('abc');
  await b.fill('4;0');
  await page.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Punkt A' })).toBeVisible();
  await a.fill('1');
  await page.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Punkt A' })).toContainText('x;y');
  await a.fill('1;1');
  await b.fill('4;zły');
  await page.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Punkt B' })).toBeVisible();
  await expect(historia(page, 0)).toBeVisible();
  const p = await zapisz(page);
  expect(p.dimensions).toHaveLength(0);
});

test('schowek przyciskami (także telefon): Kopiuj → Wklej → Cofnij', async ({ page }) => {
  const kopiuj = schowek(page).getByRole('button', { name: 'Kopiuj', exact: true });
  const wklej = schowek(page).getByRole('button', { name: 'Wklej', exact: true });
  const powiel = schowek(page).getByRole('button', { name: 'Powiel', exact: true });
  // Bez zaznaczenia i bez schowka nic nie jest dostępne.
  await expect(kopiuj).toBeDisabled();
  await expect(wklej).toBeDisabled();
  await expect(powiel).toBeDisabled();
  await naListe(page, 'dom-1').click();
  await expect(kopiuj).toBeEnabled();
  await expect(powiel).toBeEnabled();
  await expect(wklej).toBeDisabled();
  await kopiuj.click();
  await expect(wklej).toBeEnabled();
  await wklej.click();
  await expect(obiekt(page, 'dom-2')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(historia(page, 1)).toBeVisible();
  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  await expect(obiekt(page, 'dom-2')).toHaveCount(0);
  await expect(historia(page, 0)).toBeVisible();
});

test('„Wklej” działa bez zaznaczenia, gdy schowek jest pełny; „Powiel” już przy jednym obiekcie', async ({
  page,
}) => {
  await naListe(page, 'dom-1').click();
  await schowek(page).getByRole('button', { name: 'Kopiuj', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(zaznaczone(page)).toHaveCount(0);
  const wklej = schowek(page).getByRole('button', { name: 'Wklej', exact: true });
  await expect(wklej).toBeEnabled();
  await wklej.click();
  await expect(obiekt(page, 'dom-2')).toHaveCount(1);
  await schowek(page).getByRole('button', { name: 'Powiel', exact: true }).click();
  await expect(obiekt(page, 'dom-3')).toHaveAttribute('data-zaznaczony', 'true');
  await expect(historia(page, 2)).toBeVisible();
});

test('tryb „Zaznacz wiele” (także telefon): dotknięcie dokłada i zdejmuje z zaznaczenia', async ({
  page,
}) => {
  await otworz(page, WZORZEC);
  const tryb = schowek(page).getByRole('button', { name: 'Zaznacz wiele', exact: true });
  await expect(tryb).toHaveAttribute('aria-pressed', 'false');
  const g = await srodekObiektu(page, 'garaz-1');
  await page.mouse.click(g.x, g.y);
  await expect(zaznaczone(page)).toHaveCount(1);
  await tryb.click();
  await expect(tryb).toHaveAttribute('aria-pressed', 'true');
  const w = await srodekObiektu(page, 'studnia-1');
  await page.mouse.click(w.x, w.y);
  await expect(zaznaczone(page)).toHaveCount(2);
  await expect(page.getByTestId('liczba-zaznaczonych')).toContainText('2');
  const d = await srodekObiektu(page, 'dom-1');
  await page.mouse.click(d.x, d.y);
  await expect(zaznaczone(page)).toHaveCount(3);
  // Ponowne dotknięcie zdejmuje z zaznaczenia.
  await page.mouse.click(w.x, w.y);
  await expect(zaznaczone(page)).toHaveCount(2);
  await expect(obiekt(page, 'studnia-1')).not.toHaveAttribute('data-zaznaczony');
  // Puste miejsce w trybie wielokrotnym niczego nie odznacza.
  const rz = await rzut(page).boundingBox();
  if (!rz) throw new Error('brak rzutu');
  await page.mouse.click(rz.x + 5, rz.y + rz.height / 2);
  await expect(zaznaczone(page)).toHaveCount(2);
  // Po wyłączeniu zwykłe kliknięcie znów zaznacza jeden obiekt.
  await tryb.click();
  await expect(tryb).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.click(d.x, d.y);
  await expect(zaznaczone(page)).toHaveCount(1);
});

test('lista obiektów pokazuje całe zaznaczenie; Shift/Ctrl+klik dokłada, tryb wielu przełącza', async ({
  page,
}) => {
  await otworz(page, WZORZEC);
  const garaz = naListe(page, 'garaz-1');
  const studnia = naListe(page, 'studnia-1');
  await garaz.click();
  await studnia.click({ modifiers: ['Shift'] });
  await expect(zaznaczone(page)).toHaveCount(2);
  await expect(garaz).toHaveAttribute('aria-pressed', 'true');
  await expect(studnia).toHaveAttribute('aria-pressed', 'true');
  await expect(naListe(page, 'dom-1')).toHaveAttribute('aria-pressed', 'false');
  await naListe(page, 'dom-1').click({ modifiers: ['Control'] });
  await expect(zaznaczone(page)).toHaveCount(3);
  await studnia.click({ modifiers: ['Shift'] });
  await expect(zaznaczone(page)).toHaveCount(2);
  await expect(studnia).toHaveAttribute('aria-pressed', 'false');
  // Tryb wielu: zwykłe kliknięcie w liście przełącza.
  await schowek(page).getByRole('button', { name: 'Zaznacz wiele', exact: true }).click();
  await studnia.click();
  await expect(zaznaczone(page)).toHaveCount(3);
  await garaz.click();
  await expect(zaznaczone(page)).toHaveCount(2);
  await expect(garaz).toHaveAttribute('aria-pressed', 'false');
});

test('przeciągnięcie głównego obiektu zostawia zaznaczenie wielu', async ({ page }) => {
  await otworz(page, WZORZEC);
  await shiftKlik(page, 'garaz-1');
  await shiftKlik(page, 'studnia-1');
  await expect(zaznaczone(page)).toHaveCount(2);
  const s = await srodekObiektu(page, 'studnia-1');
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + 25, s.y + 5, { steps: 5 });
  await page.mouse.up();
  const po = await srodekObiektu(page, 'studnia-1');
  expect(po.x).toBeGreaterThan(s.x + 10);
  await expect(zaznaczone(page)).toHaveCount(2);
  await expect(page.getByTestId('liczba-zaznaczonych')).toContainText('2');
});

test('Backspace i Delete w trakcie przeciągania nie usuwają przeciąganego obiektu', async ({
  page,
}) => {
  await otworz(page, WZORZEC);
  const wszystkie = page.getByTestId('obiekt');
  await naListe(page, 'studnia-1').click();
  const s = await srodekObiektu(page, 'studnia-1');
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + 25, s.y + 5, { steps: 5 });
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Delete');
  await expect(wszystkie).toHaveCount(11);
  await page.mouse.up();
  await expect(wszystkie).toHaveCount(11);
  await expect(obiekt(page, 'studnia-1')).toHaveCount(1);
  // Po zakończeniu gestu Delete znów usuwa zaznaczony obiekt.
  await page.keyboard.press('Delete');
  await expect(wszystkie).toHaveCount(10);
});

test('Ctrl+C przy zaznaczonym tekście na stronie kopiuje tekst, a nie obiekty', async ({
  page,
}) => {
  await naListe(page, 'dom-1').click();
  await page.evaluate(() => {
    const el = document.querySelector('footer span');
    if (!el) throw new Error('brak stopki');
    window.getSelection()?.selectAllChildren(el);
  });
  await ctrl(page, 'c');
  await expect(schowek(page).getByTestId('stan-schowka')).toHaveText('Schowek pusty');
  await ctrl(page, 'v');
  await expect(page.getByTestId('obiekt')).toHaveCount(1);
});

test('„Skróty”: aria-controls, fokus na nagłówku pomocy, po zamknięciu fokus wraca na przycisk', async ({
  page,
}) => {
  // Selektor bez roli: na telefonie przycisk po kliknięciu chowa się z arkuszem „Menu”.
  const przycisk = page.locator('header').locator('button', { hasText: 'Skróty' });
  await expect(przycisk).not.toHaveAttribute('aria-controls');
  await klikNaglowka(page, 'Skróty');
  const sekcja = page.getByRole('region', { name: 'Skróty klawiaturowe' });
  const id = await sekcja.getAttribute('id');
  expect(id).toBeTruthy();
  await expect(przycisk).toHaveAttribute('aria-controls', id ?? '');
  await expect(przycisk).toHaveAttribute('aria-expanded', 'true');
  await expect(sekcja.getByRole('heading', { name: 'Skróty klawiaturowe' })).toBeFocused();
  await sekcja.getByRole('button', { name: 'Zamknij' }).click();
  await expect(sekcja).toHaveCount(0);
  // Na telefonie „Skróty” są w arkuszu „Menu” — fokus wraca do „Menu” (E23-01b).
  await expect(
    przycisk.or(page.getByRole('button', { name: 'Menu', exact: true })).locator('visible=true'),
  ).toBeFocused();
});
