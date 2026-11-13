import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E16-03b — budynek „na dzień” w 3D (wzorzec `budowa-plan`, 8 dni z `.oczekiwane.json`). Suwak dnia to
 * E16-03c (interfejs), więc widok podajemy hakiem `__scena.ustawDzienBudowy` (tylko build e2e); lista
 * części siatki domu w haku `__scena.budowa.domy` ⊂ lista części z widoku, a części spoza listy nie mają
 * ani jednego trójkąta.
 */

const PROJEKT = readFileSync(
  new URL('../wzorcowe/budowa-plan.planer.json', import.meta.url),
  'utf8',
);
const DNI = (
  JSON.parse(
    readFileSync(new URL('../wzorcowe/budowa-plan.oczekiwane.json', import.meta.url), 'utf8'),
  ) as {
    widokiBudowy: { dni: { dzien: string; opis: string; czesci: string[]; obiekty: string[] }[] };
  }
).widokiBudowy.dni;

interface Budowa {
  aktywna: boolean;
  czesci: string[];
  obiekty: string[];
  domy: Record<string, { czesci: string[]; trojkaty: number }>;
}
interface Hak {
  klatki: { obiekty: Record<string, { min: number[]; max: number[] }> }[];
  budowa: Budowa;
  rysowania: number;
  ustawDzienBudowy(dzien: string | null): Promise<void>;
}
type OknoZHakiem = { __scena?: Hak };

async function wejdz(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'budowa.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(PROJEKT),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as OknoZHakiem).__scena !== undefined);
}

const CZESCI = ['fundamenty', 'sciany', 'stropy', 'schody', 'dach', 'szyby', 'skrzydla'];
const dzien = (page: Page, d: string | null) =>
  page.evaluate((x) => (window as unknown as OknoZHakiem).__scena?.ustawDzienBudowy(x), d);
const budowa = (page: Page) =>
  page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.budowa as Budowa);

test('osiem dni wzorca: części siatki domu w haku zgodne z widokiem budowy', async ({ page }) => {
  await wejdz(page);
  // Bez widoku: pełny dom, brak fundamentu.
  expect((await budowa(page)).aktywna).toBe(false);
  expect((await budowa(page)).domy['dom-1']?.czesci).toContain('dach');
  expect((await budowa(page)).domy['dom-1']?.czesci).not.toContain('fundamenty');

  for (const d of DNI) {
    await dzien(page, d.dzien);
    // Pierwszy dzień ma pustą listę części — czekamy więc na aktywny widok, nie na samą listę.
    await expect
      .poll(async () => {
        const w = await budowa(page);
        return w.aktywna ? w.czesci : null;
      }, d.opis)
      .toEqual(d.czesci);
    // Siatka domu w scenie zmienia się w efekcie po zatwierdzeniu — czekamy na zgodny zestaw części.
    const oczekiwaneCzesci = CZESCI.filter((c) => d.czesci.includes(c));
    await expect
      .poll(async () => {
        const dom = (await budowa(page)).domy['dom-1']?.czesci ?? [];
        return CZESCI.filter((c) => dom.includes(c));
      }, d.opis)
      .toEqual(oczekiwaneCzesci);
    const b = await budowa(page);
    const dom = b.domy['dom-1']?.czesci ?? [];
    for (const c of dom) expect(d.czesci, `${d.opis}: ${c}`).toContain(c);
    for (const c of CZESCI) {
      if (d.czesci.includes(c)) expect(dom, `${d.opis}: brak ${c}`).toContain(c);
      else expect(dom, `${d.opis}: nadmiarowa ${c}`).not.toContain(c);
    }
    // Obiekty spoza budynków (ściany działowe) — dokładnie te z widoku. Hak `budowa` zmienia się przy
    // zatwierdzeniu Reacta, a `klatki` dopiero w klatce narysowanej po nim — czekamy na tę klatkę.
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const h = (window as unknown as OknoZHakiem).__scena;
            return Object.keys(h?.klatki.at(-1)?.obiekty ?? {})
              .filter((id) => id.startsWith('sciana-'))
              .sort();
          }),
        d.opis,
      )
      .toEqual([...d.obiekty].sort());
  }

  // „Pełny dom” wraca po zdjęciu widoku.
  await dzien(page, null);
  await expect.poll(async () => (await budowa(page)).aktywna).toBe(false);
  expect((await budowa(page)).domy['dom-1']?.czesci).toContain('dach');
});

test('mury rosną kondygnacjami, a wywołania rysowania nie rosną względem pełnego domu', async ({
  page,
}) => {
  await wejdz(page);
  const rysowania = () =>
    page.evaluate(() => (window as unknown as OknoZHakiem).__scena?.rysowania ?? 0);
  const wysokosc = async () =>
    page.evaluate(() => {
      const o = (window as unknown as OknoZHakiem).__scena?.klatki.at(-1)?.obiekty['dom-1'];
      return o ? o.max[1] : 0;
    });
  await expect.poll(rysowania).toBeGreaterThan(0);
  const pelne = await rysowania();
  await dzien(page, '2028-09-10');
  await expect.poll(wysokosc).toBeCloseTo(2.6, 3);
  await dzien(page, '2028-12-05');
  await expect.poll(wysokosc).toBeCloseTo(5.65, 3);
  await dzien(page, '2029-03-10');
  await expect.poll(async () => (await budowa(page)).czesci).toContain('dach');
  expect(await rysowania()).toBeLessThanOrEqual(pelne + 1);
});

test('spacer zawsze w pełnym domu (bez filtra budowy)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Spacer sprawdzany na desktopie.');
  await wejdz(page);
  await dzien(page, '2028-09-10');
  await expect.poll(async () => (await budowa(page)).domy['dom-1']?.czesci).not.toContain('dach');
  await page.getByRole('button', { name: 'Spacer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zakończ spacer' })).toBeVisible();
  await expect.poll(async () => (await budowa(page)).aktywna).toBe(false);
  await expect.poll(async () => (await budowa(page)).domy['dom-1']?.czesci).toContain('dach');
});
