import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { suwakGodziny } from './slonceUi';

/*
 * E9-10 — szczegóły architektury budynków w scenie 3D (desktop i telefon): parapety, rynny, rury,
 * komin, cokół, lampa; noc (słońce pod horyzontem) zapala okna; poziom 4 jest bez szczegółów.
 * Liczby elementów czytamy z haka `__scena.szczegoly` (z geometrii węzłów modeli), emisję z uniformu
 * nocy. Wzorzec `modele-3d`: dom dwuspadowy z oknem i drzwiami, dom L z dachem jednospadowym, dom
 * czterospadowy i garaż z dachem płaskim.
 */

interface Liczby {
  okna: number;
  drzwi: number;
  parapety: number;
  rynny: number;
  rury: number;
  obrobki: number;
  gasiory: number;
  kominy: number;
  cokol: number;
  lampy: number;
  oknaSwiecace: number;
}
interface Szczegoly {
  budynki: Record<string, Liczby>;
  emisjaSzyb: number;
  emisjaLampy: number;
}
interface Haki {
  szczegoly: Szczegoly;
  slonce: { wysokosc: number };
  rysowania: number;
  klatki: { numer: number; obiekty: Record<string, unknown> }[];
  ustawPoziom(n: number): void;
}

const hak = <T>(page: Page, f: (h: Haki) => T) =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

const KATALOG = new URL('../wzorcowe/', import.meta.url);
const TEKST_WZORCA = readFileSync(new URL('modele-3d.planer.json', KATALOG), 'utf8');
/** Zapis wzorca: liczba okien (kind „window”) w otworach domu `dom-1`. */
const OKNA_DOMU_1 = (
  JSON.parse(TEKST_WZORCA) as {
    objects: { id: string; walls?: { openings: { kind: string }[] }[] }[];
  }
).objects
  .find((o) => o.id === 'dom-1')
  ?.walls?.flatMap((s) => s.openings)
  .filter((o) => o.kind === 'window').length;

/** Zmiana słońca przelicza niebo i cienie — na programowym GL trwa dłużej niż domyślne 5 s. */
const DLUGO = { timeout: 25_000 };

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });

async function otworz(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'modele-3d.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(TEKST_WZORCA),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena !== undefined,
  );
  await expect
    .poll(() => hak(page, (h) => Object.keys(h.szczegoly.budynki).length), {
      message: 'scena nie zbudowała szczegółów budynków',
    })
    .toBe(4);
}

const budynki = (page: Page) => hak(page, (h) => h.szczegoly.budynki);
const emisja = (page: Page) =>
  hak(page, (h) => ({ szyb: h.szczegoly.emisjaSzyb, lampy: h.szczegoly.emisjaLampy }));

test.describe('szczegóły architektury w 3D (E9-10)', () => {
  test.setTimeout(120_000);

  test('wzorzec: parapety = liczba okien, komin 1 dla dachu spadzistego i 0 dla płaskiego, rynny i cokół', async ({
    page,
  }) => {
    const bledy: string[] = [];
    page.on('pageerror', (e) => bledy.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') bledy.push(m.text());
    });
    await otworz(page);
    const b = await budynki(page);
    expect(OKNA_DOMU_1).toBe(1);

    // Dom dwuspadowy: okno z parapetem, drzwi, dwie rynny z rurami, kalenica z gąsiorem i kominem, cokół w 5 częściach
    // (4 ściany + przerwa w drzwiach), lampa przy drzwiach, okno świeci nocą.
    expect(b['dom-1']).toEqual({
      okna: 1,
      drzwi: 1,
      parapety: OKNA_DOMU_1,
      rynny: 2,
      rury: 2,
      obrobki: 2,
      gasiory: 1,
      kominy: 1,
      cokol: 5,
      lampy: 1,
      oknaSwiecace: 1,
    });
    // Dach jednospadowy (dom L): jedna rynna, komin pod górną krawędzią.
    expect(b['dom-l']).toMatchObject({
      rynny: 1,
      rury: 1,
      gasiory: 0,
      kominy: 1,
      drzwi: 1,
      okna: 0,
    });
    // Dach czterospadowy: cztery rynny i rury, kalenica + cztery naroża, komin.
    expect(b['dom-2']).toMatchObject({ rynny: 4, rury: 4, obrobki: 4, gasiory: 5, kominy: 1 });
    // Dach płaski (garaż): bez rynien i komina, z cokołem.
    expect(b['garaz-1']).toMatchObject({ rynny: 0, rury: 0, gasiory: 0, kominy: 0, lampy: 0 });
    expect(b['garaz-1']?.cokol).toBeGreaterThan(0);
    expect(bledy).toEqual([]);
  });

  test('dodanie okna w panelu dodaje parapet (liczby idą za projektem)', async ({ page }) => {
    await otworz(page);
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    const panel = page.getByTestId('panel-obiektu');
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'Dodaj okno — ściana wschodnia', exact: true }).click();
    await expect
      .poll(async () => (await budynki(page))['dom-1']?.parapety, {
        message: 'parapet nowego okna',
      })
      .toBe(2);
    expect((await budynki(page))['dom-1']).toMatchObject({ okna: 2, parapety: 2 });
  });

  test('noc: okna i lampa świecą (emisja > 0), w dzień emisja 0', async ({ page }) => {
    const bledy: string[] = [];
    page.on('pageerror', (e) => bledy.push(e.message));
    await otworz(page);
    // W buildzie e2e data jest stała (21.06.2026), godzina 12:00 — słońce wysoko.
    expect((await hak(page, (h) => h.slonce.wysokosc)) > 0).toBe(true);
    expect(await emisja(page)).toEqual({ szyb: 0, lampy: 0 });

    await (await suwakGodziny(page)).fill('1380');
    await expect.poll(() => hak(page, (h) => h.slonce.wysokosc), DLUGO).toBeLessThan(0);
    await expect.poll(async () => (await emisja(page)).szyb, DLUGO).toBeGreaterThan(0);
    const w = await emisja(page);
    expect(w.lampy).toBeGreaterThan(w.szyb);
    // Świecące okna wzorca (dom-1: jedno okno, świeci).
    expect((await budynki(page))['dom-1']?.oknaSwiecace).toBe(1);

    await (await suwakGodziny(page)).fill('720');
    await expect.poll(() => hak(page, (h) => h.slonce.wysokosc), DLUGO).toBeGreaterThan(0);
    await expect.poll(async () => await emisja(page), DLUGO).toEqual({ szyb: 0, lampy: 0 });
    expect(bledy).toEqual([]);
  });

  test('poziom 4 (Oszczędna) jest bez szczegółów i bez emisji, niższy poziom je przywraca', async ({
    page,
  }) => {
    await otworz(page);
    await (await suwakGodziny(page)).fill('1380');
    await expect.poll(async () => (await emisja(page)).szyb, DLUGO).toBeGreaterThan(0);

    await hak(page, (h) => h.ustawPoziom(4));
    await expect.poll(async () => Object.keys(await budynki(page)).length, DLUGO).toBe(0);
    expect(await emisja(page)).toEqual({ szyb: 0, lampy: 0 });
    // Obiekty nadal są (modele bez szczegółów), tylko bez dodatków.
    expect(
      await hak(page, (h) => Object.keys(h.klatki[h.klatki.length - 1]?.obiekty ?? {}).length),
    ).toBeGreaterThan(3);

    await hak(page, (h) => h.ustawPoziom(3));
    await expect.poll(async () => Object.keys(await budynki(page)).length, DLUGO).toBe(4);
    await expect.poll(async () => (await emisja(page)).szyb, DLUGO).toBeGreaterThan(0);
  });

  test('budżet wywołań rysowania ze szczegółami ≤ 2 × (obiekty + 4), także nocą', async ({
    page,
  }) => {
    await otworz(page);
    const obiekty = await hak(
      page,
      (h) => Object.keys(h.klatki[h.klatki.length - 1]?.obiekty ?? {}).length,
    );
    await (await suwakGodziny(page)).fill('1380');
    await expect.poll(async () => (await emisja(page)).szyb, DLUGO).toBeGreaterThan(0);
    await expect.poll(() => hak(page, (h) => h.rysowania), DLUGO).toBeGreaterThan(0);
    const rysowania = await hak(page, (h) => h.rysowania);
    expect(rysowania, `rysowania: ${rysowania}, obiekty: ${obiekty}`).toBeLessThanOrEqual(
      2 * (obiekty + 4),
    );
  });
});
