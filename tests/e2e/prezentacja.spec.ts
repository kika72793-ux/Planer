import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/*
 * E9-05 — tryb prezentacji: zdjęcie PNG (Ekran, Full HD, 4K, rozmycie tła) i przelot kamery.
 * Hak `__scena.prezentacja` = { stan, tryb, ujecie, zdjecie, pamiec }. Zdjęcie powstaje na renderowaniu
 * programowym (SwiftShader) bez łańcucha efektów (tryb Auto), więc rysuje wprost; rozmycie tła buduje
 * łańcuch z samą głębią ostrości. Klatki na SwiftShader są wolne, więc testy czekają na warunki.
 */

interface Zdjecie {
  szerokosc: number;
  wysokosc: number;
  bajty: number;
  lancuch: boolean;
  glebia: boolean;
}
interface Prezentacja {
  stan: 'brak' | 'przelot' | 'zdjecie';
  tryb: 'ruch' | 'ujecia' | null;
  ujecie: number | null;
  zdjecie: Zdjecie | null;
  pamiec: { tekstury: number; celeRenderowania: number };
}
interface Haki {
  klatki: { numer: number }[];
  kamera: { pozycja: [number, number, number]; cel: [number, number, number] };
  prezentacja: Prezentacja;
}

const hak = <T>(page: Page, f: (h: Haki) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;
const prezentacja = (page: Page) => hak(page, (h) => h.prezentacja);
const kamera = (page: Page) => hak(page, (h) => h.kamera);
const numerKlatki = (page: Page) => hak(page, (h) => h.klatki.at(-1)?.numer ?? 0);
const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const pozycjaMenu = (page: Page, nazwa: string) =>
  page.getByRole('menu', { name: 'Zdjęcie widoku 3D' }).getByRole('menuitem', { name: nazwa });

async function otworz3D(page: Page, adres = '/') {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') bledy.push(m.text());
  });
  await page.goto(adres);
  const trzyD = przycisk(page, '3D');
  await expect(trzyD).toBeVisible();
  // Zapamiętany widok (ADR-026) może już pokazywać scenę 3D.
  if ((await trzyD.getAttribute('aria-pressed')) !== 'true') await trzyD.click();
  await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => (window as never as { __scena?: object }).__scena, null, {
    timeout: 20_000,
  });
  await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });
  return bledy;
}

/** Klik myszą na komputerze, dotknięcie na telefonie. */
async function dotknij(cel: Locator, dotyk: boolean) {
  if (dotyk) await cel.tap();
  else await cel.click();
}

async function otworzMenuZdjecia(page: Page, dotyk: boolean) {
  await dotknij(przycisk(page, 'Zdjęcie'), dotyk);
  await expect(page.getByRole('menu', { name: 'Zdjęcie widoku 3D' })).toBeVisible();
}

/** Rozmiar bufora płótna sceny (px). */
const plotno = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="scena-3d"] canvas');
    return c ? [c.width, c.height] : null;
  });

/** Szerokość i wysokość z nagłówka PNG (sygnatura, potem blok IHDR: długość, typ, szerokość, wysokość). */
function naglowekPng(bajty: Buffer) {
  expect(bajty.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(bajty.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return { szerokosc: bajty.readUInt32BE(16), wysokosc: bajty.readUInt32BE(20) };
}

const WZORZEC_NAZWY = /^planer-dzialka-\d{4}-\d{2}-\d{2}-\d{4}\.png$/;

/** Wybiera pozycję menu zdjęcia i zwraca pobrany plik (nazwa i bajty). */
async function zrobZdjecie(page: Page, nazwa: string, dotyk: boolean) {
  await otworzMenuZdjecia(page, dotyk);
  const [pobranie] = await Promise.all([
    page.waitForEvent('download', { timeout: 240_000 }),
    dotknij(pozycjaMenu(page, nazwa), dotyk),
  ]);
  const sciezka = await pobranie.path();
  return { nazwa: pobranie.suggestedFilename(), bajty: readFileSync(sciezka) };
}

/** Czeka, aż stan prezentacji wróci do „brak” (koniec zdjęcia, nakładka zdjęta). */
async function poZdjeciu(page: Page) {
  await expect.poll(async () => (await prezentacja(page)).stan, { timeout: 120_000 }).toBe('brak');
  await expect(page.getByTestId('zdjecie-przygotowanie')).toHaveText('');
}

/** Czeka, aż scena przestanie rysować klatki (rysowanie na żądanie): numer nie rośnie przez ~2 s. */
async function sceneSpokojna(page: Page) {
  let poprzedni = -1;
  let stale = 0;
  for (let i = 0; i < 240 && stale < 4; i++) {
    await page.waitForTimeout(500);
    const numer = await numerKlatki(page);
    stale = numer === poprzedni ? stale + 1 : 0;
    poprzedni = numer;
  }
  expect(stale, 'scena nie uspokoiła się (pętla klatek?)').toBeGreaterThanOrEqual(4);
}

const odleglosc = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - (b[i] ?? 0)));

test('menu zdjęcia: pozycje, klawiatura i przyciski prezentacji znikają w spacerze', async ({
  page,
  isMobile,
}) => {
  const bledy = await otworz3D(page);
  const przyciskZdjecia = przycisk(page, 'Zdjęcie');
  await expect(przyciskZdjecia).toHaveAttribute('aria-haspopup', 'menu');
  await expect(przyciskZdjecia).toHaveAttribute('aria-expanded', 'false');
  await expect(przycisk(page, 'Przelot')).toBeVisible();

  await otworzMenuZdjecia(page, isMobile);
  await expect(przyciskZdjecia).toHaveAttribute('aria-expanded', 'true');
  await expect(pozycjaMenu(page, 'Ekran')).toBeVisible();
  await expect(pozycjaMenu(page, 'Full HD (1920×1080)')).toBeVisible();
  await expect(pozycjaMenu(page, '4K (3840×2160)')).toBeVisible();
  const rozmycie = page
    .getByRole('menu', { name: 'Zdjęcie widoku 3D' })
    .getByRole('menuitemcheckbox', { name: 'Rozmycie tła' });
  // Domyślnie wyłączone; w trybie Auto na SwiftShader poziom bieżący to Ultra (0), więc dostępne.
  await expect(rozmycie).toHaveAttribute('aria-checked', 'false');
  if (isMobile) {
    // Telefon: 4K wyłączone z opisem powodu; reszta działa.
    await expect(pozycjaMenu(page, '4K (3840×2160)')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('menu', { name: 'Zdjęcie widoku 3D' })).toContainText(
      'za mało pamięci',
    );
  } else {
    await expect(pozycjaMenu(page, '4K (3840×2160)')).not.toHaveAttribute('aria-disabled', 'true');
  }
  await rozmycie.click();
  await expect(rozmycie).toHaveAttribute('aria-checked', 'true');
  await rozmycie.click();
  await expect(rozmycie).toHaveAttribute('aria-checked', 'false');

  // Esc zamyka menu i oddaje fokus przyciskowi (nie dociera do skrótów edytora).
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Zdjęcie widoku 3D' })).toBeHidden();
  await expect(przyciskZdjecia).toBeFocused();
  // ↓ na przycisku otwiera menu, Home / End poruszają się po pozycjach.
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menu', { name: 'Zdjęcie widoku 3D' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('menu', { name: 'Zdjęcie widoku 3D' })).toHaveAttribute(
    'aria-activedescendant',
    /pozycja-4$/,
  );
  await page.keyboard.press('Escape');

  // W spacerze przycisków prezentacji nie ma (jak „Jakość” i „Dopasuj widok”).
  await przycisk(page, 'Spacer').click();
  await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
  await expect(przycisk(page, 'Zdjęcie')).toHaveCount(0);
  await expect(przycisk(page, 'Przelot')).toHaveCount(0);
  expect(bledy).toEqual([]);
});

test('zdjęcie „Full HD” pobiera PNG 1920×1080, a renderer wraca do pierwotnego rozmiaru', async ({
  page,
  isMobile,
}) => {
  test.slow();
  const bledy = await otworz3D(page);
  const przed = await plotno(page);
  expect(przed).not.toBeNull();
  const pamiecPrzed = (await prezentacja(page)).pamiec;
  expect((await prezentacja(page)).zdjecie).toBeNull();

  await otworzMenuZdjecia(page, isMobile);
  const pobieranie = page.waitForEvent('download', { timeout: 240_000 });
  await dotknij(pozycjaMenu(page, 'Full HD (1920×1080)'), isMobile);
  // Stan „Przygotowuję zdjęcie…” (aria-live, nie role=status).
  const stan = page.getByTestId('zdjecie-przygotowanie');
  await expect(stan).toHaveText('Przygotowuję zdjęcie…');
  await expect(stan).toHaveAttribute('aria-live', 'polite');
  await expect(stan).not.toHaveAttribute('role', /./);
  const plik = await pobieranie;
  await poZdjeciu(page);

  expect(plik.suggestedFilename()).toMatch(WZORZEC_NAZWY);
  const bajty = readFileSync(await plik.path());
  expect(naglowekPng(bajty)).toEqual({ szerokosc: 1920, wysokosc: 1080 });
  const p = await prezentacja(page);
  expect(p.zdjecie).toMatchObject({ szerokosc: 1920, wysokosc: 1080, bajty: bajty.length });
  // Tryb Auto na renderowaniu programowym: bez łańcucha, bez rozmycia.
  expect(p.zdjecie).toMatchObject({ lancuch: false, glebia: false });

  // Płótno wróciło do pierwotnego rozmiaru, scena się narysowała i uspokoiła, cele renderowania zwolnione.
  expect(await plotno(page)).toEqual(przed);
  await sceneSpokojna(page);
  expect(p.pamiec.celeRenderowania).toBeLessThanOrEqual(pamiecPrzed.celeRenderowania);
  expect((await prezentacja(page)).pamiec.tekstury).toBeLessThanOrEqual(pamiecPrzed.tekstury);
  // Informacja o zapisie trafia do strefy komunikatów (aria-live).
  await expect(page.getByTestId('scena-3d-status')).toContainText('Zapisano zdjęcie 1920×1080');
  expect(bledy).toEqual([]);
});

test('zdjęcie „Ekran” ma rozmiar płótna, a rozmycie tła buduje łańcuch z głębią ostrości', async ({
  page,
  isMobile,
}) => {
  test.setTimeout(300_000);
  const bledy = await otworz3D(page);
  const rozmiar = await plotno(page);
  const pamiecPrzed = (await prezentacja(page)).pamiec;

  const zwykle = await zrobZdjecie(page, 'Ekran', isMobile);
  await poZdjeciu(page);
  expect(zwykle.nazwa).toMatch(WZORZEC_NAZWY);
  expect([naglowekPng(zwykle.bajty).szerokosc, naglowekPng(zwykle.bajty).wysokosc]).toEqual(
    rozmiar,
  );
  expect((await prezentacja(page)).zdjecie).toMatchObject({ lancuch: false, glebia: false });

  // Rozmycie tła: to samo ujęcie, ale łańcuch z DoF + SMAA; zapamiętywane tylko w menu (domyślnie wyłączone).
  await otworzMenuZdjecia(page, isMobile);
  await page
    .getByRole('menu', { name: 'Zdjęcie widoku 3D' })
    .getByRole('menuitemcheckbox', { name: 'Rozmycie tła' })
    .click();
  const [pobranie] = await Promise.all([
    page.waitForEvent('download', { timeout: 280_000 }),
    dotknij(pozycjaMenu(page, 'Ekran'), isMobile),
  ]);
  const rozmyte = readFileSync(await pobranie.path());
  await poZdjeciu(page);
  expect([naglowekPng(rozmyte).szerokosc, naglowekPng(rozmyte).wysokosc]).toEqual(rozmiar);
  expect((await prezentacja(page)).zdjecie).toMatchObject({ lancuch: true, glebia: true });

  // Obraz z rozmyciem jest mniej ostry: średnia różnica sąsiednich pikseli jest wyraźnie mniejsza.
  const ostrosc = (bajty: Buffer) =>
    page.evaluate(async (b64) => {
      const u8 = Uint8Array.from(atob(b64), (z) => z.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([u8], { type: 'image/png' }));
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d') as CanvasRenderingContext2D;
      ctx.drawImage(bmp, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let suma = 0;
      for (let i = 0; i + 4 < d.length; i += 4) {
        suma += Math.abs((d[i] as number) - (d[i + 4] as number));
        suma += Math.abs((d[i + 1] as number) - (d[i + 5] as number));
      }
      return suma / (d.length / 4);
    }, bajty.toString('base64'));
  const ostroscZwykla = await ostrosc(zwykle.bajty);
  const ostroscRozmyta = await ostrosc(rozmyte);
  expect(ostroscRozmyta).toBeLessThan(ostroscZwykla * 0.95);

  // Po zdjęciu z łańcuchem cele renderowania i tekstury łańcucha są zwolnione, a scena spokojna.
  await sceneSpokojna(page);
  const pamiecPo = (await prezentacja(page)).pamiec;
  expect(pamiecPo.celeRenderowania).toBeLessThanOrEqual(pamiecPrzed.celeRenderowania);
  expect(pamiecPo.tekstury).toBeLessThanOrEqual(pamiecPrzed.tekstury);
  expect(await plotno(page)).toEqual(rozmiar);
  expect(bledy).toEqual([]);
});

test('Ultra wybrany ręcznie: zdjęcie przez pełny łańcuch (z rozmyciem tła) i bez wycieków celów renderowania', async ({
  page,
  isMobile,
}) => {
  test.setTimeout(420_000);
  const bledy = await otworz3D(page);
  // Ręczny wybór Ultra znosi ograniczenie renderowania programowego i telefonu: zdjęcie dostaje łańcuch Ultra.
  await dotknij(page.getByRole('button', { name: /^Jakość:/ }), isMobile);
  await dotknij(page.getByRole('option', { name: 'Ultra' }), isMobile);
  await expect
    .poll(() => hak(page, (h) => h.klatki.length), { timeout: 60_000 })
    .toBeGreaterThan(0);
  await sceneSpokojna(page);
  const pamiecPrzed = (await prezentacja(page)).pamiec;
  const rozmiar = await plotno(page);

  await zrobZdjecie(page, 'Ekran', isMobile);
  await poZdjeciu(page);
  expect((await prezentacja(page)).zdjecie).toMatchObject({ lancuch: true, glebia: false });

  // Dwa zdjęcia z rozmyciem tła pod rząd: każde buduje i zwalnia własny łańcuch z głębią ostrości.
  for (let i = 0; i < 2; i++) {
    await otworzMenuZdjecia(page, isMobile);
    if (i === 0) {
      await page
        .getByRole('menu', { name: 'Zdjęcie widoku 3D' })
        .getByRole('menuitemcheckbox', { name: 'Rozmycie tła' })
        .click();
    }
    const [pobranie] = await Promise.all([
      page.waitForEvent('download', { timeout: 280_000 }),
      dotknij(pozycjaMenu(page, 'Ekran'), isMobile),
    ]);
    naglowekPng(readFileSync(await pobranie.path()));
    await poZdjeciu(page);
    expect((await prezentacja(page)).zdjecie).toMatchObject({ lancuch: true, glebia: true });
  }
  await sceneSpokojna(page);
  const pamiecPo = (await prezentacja(page)).pamiec;
  expect(pamiecPo.celeRenderowania).toBeLessThanOrEqual(pamiecPrzed.celeRenderowania);
  expect(pamiecPo.tekstury).toBeLessThanOrEqual(pamiecPrzed.tekstury);
  expect(await plotno(page)).toEqual(rozmiar);
  expect(bledy).toEqual([]);
});

test('zdjęcie „4K”: komputer — PNG 3840×2160, telefon — pozycja wyłączona („za mało pamięci”)', async ({
  page,
  isMobile,
}) => {
  test.slow();
  test.setTimeout(420_000);
  const bledy = await otworz3D(page);
  if (isMobile) {
    await otworzMenuZdjecia(page, true);
    const cztery = pozycjaMenu(page, '4K (3840×2160)');
    await expect(cztery).toHaveAttribute('aria-disabled', 'true');
    // Dotknięcie wyłączonej pozycji nic nie robi: menu zostaje, zdjęcia nie ma.
    await cztery.tap({ force: true });
    await expect(page.getByRole('menu', { name: 'Zdjęcie widoku 3D' })).toBeVisible();
    expect((await prezentacja(page)).stan).toBe('brak');
    expect((await prezentacja(page)).zdjecie).toBeNull();
    expect(bledy).toEqual([]);
    return;
  }
  const przed = await plotno(page);
  const plik = await zrobZdjecie(page, '4K (3840×2160)', false);
  await poZdjeciu(page);
  expect(plik.nazwa).toMatch(WZORZEC_NAZWY);
  expect(naglowekPng(plik.bajty)).toEqual({ szerokosc: 3840, wysokosc: 2160 });
  expect((await prezentacja(page)).zdjecie).toMatchObject({
    szerokosc: 3840,
    wysokosc: 2160,
    bajty: plik.bajty.length,
  });
  expect(await plotno(page)).toEqual(przed);
  await sceneSpokojna(page);
  expect(bledy).toEqual([]);
});

test.describe('przelot kamery', () => {
  /** Uruchamia przelot ruchomy; zwraca pozycję kamery sprzed. */
  async function start(page: Page, dotyk: boolean) {
    const przed = await kamera(page);
    await dotknij(przycisk(page, 'Przelot'), dotyk);
    await expect(przycisk(page, 'Zatrzymaj')).toBeVisible();
    await expect.poll(async () => (await prezentacja(page)).stan).toBe('przelot');
    expect((await prezentacja(page)).tryb).toBe('ruch');
    return przed;
  }

  test('startuje, zmienia pozycję kamery i rysuje klatki ciągle, a Esc kończy i scena się uspokaja', async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(180_000);
    const bledy = await otworz3D(page);
    await sceneSpokojna(page);
    const przed = await start(page, isMobile);

    // Klatki bez ruchu myszy: pętla ciągła; kamera okrąża cel (odległość od celu zbliżona do orbity).
    const klatkiStart = await numerKlatki(page);
    await expect
      .poll(() => numerKlatki(page), { timeout: 60_000 })
      .toBeGreaterThan(klatkiStart + 3);
    await expect
      .poll(async () => odleglosc((await kamera(page)).pozycja, przed.pozycja), { timeout: 60_000 })
      .toBeGreaterThan(1);
    // Cel orbity to środek działki: nie zmienia się w trakcie okrążenia (po wejściu).
    const a = await kamera(page);
    await page.waitForTimeout(1500);
    const b = await kamera(page);
    expect(odleglosc(a.cel, b.cel)).toBeLessThan(0.5);
    expect(odleglosc(a.pozycja, b.pozycja)).toBeGreaterThan(0);

    await page.keyboard.press('Escape');
    await expect.poll(async () => (await prezentacja(page)).stan).toBe('brak');
    await expect(przycisk(page, 'Przelot')).toBeVisible();
    // Po zatrzymaniu rysowanie wraca „na żądanie”: brak pętli klatek.
    await sceneSpokojna(page);
    const stala = await numerKlatki(page);
    await page.waitForTimeout(1500);
    expect(await numerKlatki(page)).toBe(stala);
    expect(bledy).toEqual([]);
  });

  test('„Zatrzymaj”, kliknięcie sceny i „Dopasuj widok” kończą przelot', async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(240_000);
    const bledy = await otworz3D(page);
    await start(page, isMobile);
    await dotknij(przycisk(page, 'Zatrzymaj'), isMobile);
    await expect.poll(async () => (await prezentacja(page)).stan).toBe('brak');
    await expect(przycisk(page, 'Przelot')).toBeVisible();
    await sceneSpokojna(page);

    await start(page, isMobile);
    const pudlo = await page.locator('[data-testid="scena-3d"] canvas').boundingBox();
    if (!pudlo) throw new Error('brak płótna sceny');
    const x = pudlo.x + pudlo.width / 2;
    const y = pudlo.y + pudlo.height / 2;
    if (isMobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect.poll(async () => (await prezentacja(page)).stan).toBe('brak');
    await sceneSpokojna(page);

    await start(page, isMobile);
    await dotknij(przycisk(page, 'Dopasuj widok'), isMobile);
    await expect.poll(async () => (await prezentacja(page)).stan).toBe('brak');
    await sceneSpokojna(page);
    expect(bledy).toEqual([]);
  });

  test('prefers-reduced-motion: cztery ujęcia statyczne z przyciskiem „Dalej”, bez pętli klatek', async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const bledy = await otworz3D(page);
    await sceneSpokojna(page);
    await dotknij(przycisk(page, 'Przelot'), isMobile);
    await expect.poll(async () => (await prezentacja(page)).tryb).toBe('ujecia');
    await expect(page.getByTestId('scena-3d-status')).toContainText('Ujęcie 1 z 4');

    const pozycje: number[][] = [];
    for (let k = 0; k < 4; k++) {
      expect((await prezentacja(page)).ujecie).toBe(k);
      await expect(page.getByTestId('scena-3d-status')).toContainText(`Ujęcie ${k + 1} z 4`);
      // Ujęcie jest statyczne: kamera się ustaliła i klatki nie powstają ciągle.
      await sceneSpokojna(page);
      pozycje.push((await kamera(page)).pozycja);
      if (k < 3) await dotknij(page.getByRole('button', { name: 'Dalej', exact: true }), isMobile);
    }
    // Cztery różne narożniki, wszystkie nad terenem.
    for (let i = 0; i < pozycje.length; i++) {
      expect((pozycje[i] as number[])[1]).toBeGreaterThan(1);
      for (let j = i + 1; j < pozycje.length; j++) {
        expect(odleglosc(pozycje[i] as number[], pozycje[j] as number[])).toBeGreaterThan(5);
      }
    }
    // Ostatnie „Dalej” kończy przegląd.
    await dotknij(page.getByRole('button', { name: 'Dalej', exact: true }), isMobile);
    await expect.poll(async () => (await prezentacja(page)).stan).toBe('brak');
    await expect(page.getByRole('button', { name: 'Dalej', exact: true })).toHaveCount(0);
    await expect(przycisk(page, 'Przelot')).toBeVisible();
    // „Zatrzymaj” też kończy w dowolnym ujęciu.
    await dotknij(przycisk(page, 'Przelot'), isMobile);
    await expect.poll(async () => (await prezentacja(page)).tryb).toBe('ujecia');
    await dotknij(przycisk(page, 'Zatrzymaj'), isMobile);
    await expect.poll(async () => (await prezentacja(page)).stan).toBe('brak');
    await sceneSpokojna(page);
    expect(bledy).toEqual([]);
  });
});
