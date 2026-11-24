import { copyFileSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E9-07 — zdjęcie fotorealistyczne (śledzenie ścieżek, `three-gpu-pathtracer`). Hak `__scena.fotorealizm` =
 * { faza, probki, cel, szerokosc, wysokosc, pamiec, po }. Na renderowaniu programowym (SwiftShader) zdjęcie
 * jest bardzo wolne, więc testy używają parametru adresu `?fotorealizm=SZERxWYSxPROBKI` (mały obraz, kilka
 * próbek). Telefon (`pointer: coarse`) dostaje opcję wyłączoną z opisem. Zmienna `FOTOREALIZM_ZRZUT` —
 * ścieżka, pod którą test zapisuje pobrany PNG do obejrzenia.
 */

interface Foto {
  faza: 'brak' | 'konfiguracja' | 'przygotowanie' | 'probkowanie' | 'zapis';
  probki: number;
  cel: number;
  szerokosc: number;
  wysokosc: number;
  pamiec: { tekstury: number; geometrie: number } | null;
  po: { pamiec: { tekstury: number; geometrie: number }; zwolniony: boolean } | null;
}
interface Haki {
  fotorealizm: Foto;
  prezentacja: { pamiec: { tekstury: number; celeRenderowania: number } };
}

const hak = <T>(page: Page, f: (h: Haki) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;
const foto = (page: Page) => hak(page, (h) => h.fotorealizm);
const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const menu = (page: Page) => page.getByRole('menu', { name: 'Zdjęcie widoku 3D' });
const pozycjaFoto = (page: Page) =>
  menu(page).getByRole('menuitem', { name: 'Fotorealistyczne (wolne)' });

async function otworz3D(page: Page, adres: string) {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') bledy.push(m.text());
  });
  await page.goto(adres);
  const trzyD = przycisk(page, '3D');
  await expect(trzyD).toBeVisible();
  if ((await trzyD.getAttribute('aria-pressed')) !== 'true') await trzyD.click();
  await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => (window as never as { __scena?: object }).__scena, null, {
    timeout: 20_000,
  });
  await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });
  return bledy;
}

async function otworzMenu(page: Page, dotyk: boolean) {
  if (dotyk) await przycisk(page, 'Zdjęcie').tap();
  else await przycisk(page, 'Zdjęcie').click();
  await expect(menu(page)).toBeVisible();
}

function naglowekPng(bajty: Buffer) {
  expect(bajty.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(bajty.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return { szerokosc: bajty.readUInt32BE(16), wysokosc: bajty.readUInt32BE(20) };
}

const WZORZEC_NAZWY = /^planer-dzialka-\d{4}-\d{2}-\d{2}-\d{4}\.png$/;

test('opcja „Fotorealistyczne (wolne)”: start, próbki rosną, „Zatrzymaj i zapisz” pobiera PNG', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Telefon: opcja wyłączona — osobny test');
  test.slow();
  test.setTimeout(420_000);
  const bledy = await otworz3D(page, '/?fotorealizm=320x180x400');
  const przed = await hak(page, (h) => h.prezentacja.pamiec);
  expect((await foto(page)).faza).toBe('brak');

  await otworzMenu(page, false);
  await expect(pozycjaFoto(page)).not.toHaveAttribute('aria-disabled', 'true');
  await pozycjaFoto(page).click();
  const panel = page.getByTestId('fotorealizm-panel');
  await expect(panel).toBeVisible();
  await expect(menu(page)).toBeHidden();
  expect((await foto(page)).faza).toBe('konfiguracja');
  await expect(page.getByTestId('fotorealizm-rozdzielczosc-ekran')).toBeChecked();
  await page.getByTestId('fotorealizm-rozdzielczosc-fullhd').check();
  await page.getByTestId('fotorealizm-rozdzielczosc-ekran').check();

  await page.getByTestId('fotorealizm-start').click();
  await expect
    .poll(async () => (await foto(page)).faza, { timeout: 60_000 })
    .not.toBe('konfiguracja');
  // Próbkowanie rusza po budowie BVH i kompilacji shadera (na SwiftShader to potrafi zająć minutę).
  await expect
    .poll(async () => (await foto(page)).probki, { timeout: 300_000 })
    .toBeGreaterThanOrEqual(1);
  const a = await foto(page);
  expect(a.faza).toBe('probkowanie');
  expect(a.szerokosc).toBe(320);
  expect(a.wysokosc).toBe(180);
  expect(a.cel).toBe(400);
  // Tymczasowy renderer istnieje w trakcie zdjęcia.
  expect(a.pamiec?.geometrie ?? 0).toBeGreaterThanOrEqual(0);
  expect(a.pamiec).not.toBeNull();
  await expect(page.getByTestId('fotorealizm-postep')).toBeVisible();
  await expect(page.getByTestId('fotorealizm-opis')).toContainText('Próbki:');
  // Próbki rosną, a interfejs odpowiada (przycisk „Anuluj” jest klikalny, Esc nie jest potrzebny).
  await expect
    .poll(async () => (await foto(page)).probki, { timeout: 120_000 })
    .toBeGreaterThan(a.probki);

  const pobieranie = page.waitForEvent('download', { timeout: 120_000 });
  await page.getByTestId('fotorealizm-zapisz').click();
  const plik = await pobieranie;
  expect(plik.suggestedFilename()).toMatch(WZORZEC_NAZWY);
  const sciezka = await plik.path();
  const bajty = readFileSync(sciezka);
  expect(naglowekPng(bajty)).toEqual({ szerokosc: 320, wysokosc: 180 });
  expect(bajty.length).toBeGreaterThan(1000);
  if (process.env['FOTOREALIZM_ZRZUT']) copyFileSync(sciezka, process.env['FOTOREALIZM_ZRZUT']);

  // Po zapisie: panel zamknięty, renderer, cele i kontekst zwolnione, pamięć głównego renderera bez zmian.
  await expect(panel).toBeHidden();
  await expect.poll(async () => (await foto(page)).faza).toBe('brak');
  // Worker zwalnia zasoby i zgłasza wynik zaraz po wysłaniu PNG.
  await expect.poll(async () => (await foto(page)).po?.zwolniony, { timeout: 30_000 }).toBe(true);
  const po = await foto(page);
  expect(po.pamiec).toBeNull();
  expect(po.po?.pamiec).toEqual({ tekstury: 0, geometrie: 0 });
  const potem = await hak(page, (h) => h.prezentacja.pamiec);
  expect(potem.celeRenderowania).toBeLessThanOrEqual(przed.celeRenderowania);
  expect(potem.tekstury).toBeLessThanOrEqual(przed.tekstury);
  await expect(page.getByTestId('scena-3d-status')).toContainText(
    'Zapisano zdjęcie fotorealistyczne',
  );
  expect(bledy).toEqual([]);
});

test('„Anuluj” w trakcie zdjęcia zwalnia zasoby i nie pobiera pliku', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Telefon: opcja wyłączona — osobny test');
  test.slow();
  test.setTimeout(420_000);
  // Najdłuższe zadanie głównego wątku (Long Tasks API): próbki idą po kawałku, interfejs odpowiada.
  await page.addInitScript(() => {
    const w = window as unknown as { __dlugie: number[] };
    w.__dlugie = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__dlugie.push(e.duration);
    }).observe({ entryTypes: ['longtask'] });
  });
  const bledy = await otworz3D(page, '/?fotorealizm=160x90x400');
  const pobrania: string[] = [];
  page.on('download', (d) => pobrania.push(d.suggestedFilename()));

  await otworzMenu(page, false);
  await pozycjaFoto(page).click();
  await page.getByTestId('fotorealizm-start').click();
  await expect.poll(async () => (await foto(page)).faza).not.toBe('konfiguracja');
  // Pierwsza kompilacja shadera na SwiftShader blokuje proces GPU (cała strona czeka, ok. 90 s) — „Anuluj”
  // sprawdzamy, gdy próbki już idą: wtedy panel znika w ≤ 5 s (worker nie blokuje interfejsu).
  await expect
    .poll(async () => (await foto(page)).probki, { timeout: 330_000 })
    .toBeGreaterThanOrEqual(1);
  const t0 = Date.now();
  await page.getByTestId('fotorealizm-anuluj').click();
  await expect(page.getByTestId('fotorealizm-panel')).toBeHidden({ timeout: 5000 });
  expect(Date.now() - t0).toBeLessThan(5000);
  const dlugie = await page.evaluate(() => (window as never as { __dlugie: number[] }).__dlugie);
  test.info().annotations.push({
    type: 'najdłuższe zadanie (ms)',
    description: String(Math.round(Math.max(0, ...dlugie))),
  });
  await expect.poll(async () => (await foto(page)).faza).toBe('brak');
  await expect.poll(async () => (await foto(page)).po?.zwolniony, { timeout: 60_000 }).toBe(true);
  expect((await foto(page)).po?.pamiec).toEqual({ tekstury: 0, geometrie: 0 });
  // Nic się nie pobiera, nawet po chwili.
  await page.waitForTimeout(1000);
  expect(pobrania).toEqual([]);
  expect(bledy).toEqual([]);
});

test('osiągnięcie celu próbek zapisuje zdjęcie samo', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Telefon: opcja wyłączona — osobny test');
  test.slow();
  test.setTimeout(420_000);
  const bledy = await otworz3D(page, '/?fotorealizm=160x90x2');
  await otworzMenu(page, false);
  await pozycjaFoto(page).click();
  const pobieranie = page.waitForEvent('download', { timeout: 360_000 });
  await page.getByTestId('fotorealizm-start').click();
  const plik = await pobieranie;
  expect(naglowekPng(readFileSync(await plik.path()))).toEqual({ szerokosc: 160, wysokosc: 90 });
  await expect(page.getByTestId('fotorealizm-panel')).toBeHidden();
  await expect.poll(async () => (await foto(page)).po?.zwolniony, { timeout: 30_000 }).toBe(true);
  expect(bledy).toEqual([]);
});

test('telefon i tablet: opcja wyłączona z komunikatem zamiast zawieszenia', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Opcja dotyczy telefonu — komputer ma osobny test');
  const bledy = await otworz3D(page, '/');
  await otworzMenu(page, true);
  const pozycja = pozycjaFoto(page);
  await expect(pozycja).toBeVisible();
  await expect(pozycja).toHaveAttribute('aria-disabled', 'true');
  await expect(pozycja).toContainText('tylko na komputerze');
  await pozycja.tap({ force: true });
  // Pozycja niedostępna nic nie robi: menu zostaje, panelu nie ma, nic się nie ładuje.
  await expect(page.getByTestId('fotorealizm-panel')).toHaveCount(0);
  expect((await foto(page)).faza).toBe('brak');
  expect(bledy).toEqual([]);
});
