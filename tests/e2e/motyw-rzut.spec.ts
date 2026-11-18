import { expect, test, type Locator, type Page } from '@playwright/test';
import { wybierzMotyw } from './naglowek';

// E9-11b: rzut 2D i nakładki sceny 3D idą za motywem (bez „jasnych arkuszy” w ciemnym).
// Kolory czytamy z `getComputedStyle` i normalizujemy przez kanwę — Tailwind daje `color-mix`
// (np. `bg-powierzchnia/90`), który przeglądarka serializuje jako oklab/color(srgb …).

type Rgba = readonly [number, number, number, number];
type Wlasciwosc = 'color' | 'backgroundColor' | 'fill' | 'stroke';

async function kolor(element: Locator, wlasciwosc: Wlasciwosc): Promise<Rgba> {
  return element.evaluate((e, w) => {
    const css = getComputedStyle(e)[w];
    const kanwa = document.createElement('canvas');
    kanwa.width = kanwa.height = 1;
    const k = kanwa.getContext('2d', { willReadFrequently: true });
    if (!k) throw new Error('Brak kontekstu 2D kanwy');
    k.clearRect(0, 0, 1, 1);
    k.fillStyle = css;
    k.fillRect(0, 0, 1, 1);
    const d = k.getImageData(0, 0, 1, 1).data;
    return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255] as const;
  }, wlasciwosc);
}

const jasnosc = ([r, g, b]: readonly number[]) => {
  const l = [r, g, b].map((v) => {
    const c = (v as number) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (l[0] as number) + 0.7152 * (l[1] as number) + 0.0722 * (l[2] as number);
};
const kontrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
/** Kolor z kryciem położony na jednolite tło (kanały 0–255). */
const naTle = ([r, g, b, a]: Rgba, tlo: number): readonly number[] =>
  [r, g, b].map((v) => v * a + tlo * (1 - a));

const jasnoscElementu = async (e: Locator, w: Wlasciwosc) => jasnosc(await kolor(e, w));

async function otworz(page: Page, adres = '/') {
  await page.goto(adres);
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

test.describe('rzut 2D w motywie ciemnym', () => {
  test.use({ colorScheme: 'dark' });

  test('tło rzutu ciemne, etykieta wymiaru jasna, brak arkusz-jasny; jasny przywraca', async ({
    page,
  }) => {
    await otworz(page);
    const rzut = page.getByTestId('rzut');
    const etykieta = page.getByTestId('etykieta-wymiaru').first();
    const dzialka = page.getByTestId('dzialka');
    await expect(etykieta).toBeAttached();

    // Żaden „jasny arkusz”: klasy nie ma ani na rzucie, ani gdziekolwiek w stronie.
    await expect(page.getByRole('region', { name: 'Rzut 2D' })).not.toHaveClass(/arkusz-jasny/);
    await expect(page.locator('.arkusz-jasny')).toHaveCount(0);

    expect(await jasnoscElementu(rzut, 'backgroundColor')).toBeLessThan(0.1);
    expect(await jasnoscElementu(etykieta, 'fill')).toBeGreaterThan(0.7);
    // Obwódka liter w kolorze tła (ciemna), działka obrysowana jasną linią.
    expect(await jasnoscElementu(etykieta, 'stroke')).toBeLessThan(0.1);
    expect(await jasnoscElementu(dzialka, 'stroke')).toBeGreaterThan(0.3);
    // Przyciski przybliżania na powierzchni motywu, napis jasny.
    const zoom = page.getByRole('button', { name: 'Przybliż' });
    expect(await jasnoscElementu(zoom, 'backgroundColor')).toBeLessThan(0.15);
    expect(await jasnoscElementu(zoom, 'color')).toBeGreaterThan(0.7);

    await wybierzMotyw(page, 'Jasny');
    expect(await jasnoscElementu(rzut, 'backgroundColor')).toBeGreaterThan(0.9);
    expect(await jasnoscElementu(etykieta, 'fill')).toBeLessThan(0.1);
    expect(await jasnoscElementu(etykieta, 'stroke')).toBeGreaterThan(0.9);
    expect(await jasnoscElementu(zoom, 'backgroundColor')).toBeGreaterThan(0.9);
    expect(await jasnoscElementu(zoom, 'color')).toBeLessThan(0.1);

    await wybierzMotyw(page, 'Ciemny');
    expect(await jasnoscElementu(rzut, 'backgroundColor')).toBeLessThan(0.1);
    expect(await jasnoscElementu(etykieta, 'fill')).toBeGreaterThan(0.7);
  });

  test('obiekty: ciemne wypełnienia i jasne obrysy; etykieta obiektu czytelna na wypełnieniu', async ({
    page,
  }) => {
    await otworz(page);
    const obrysy = page.getByTestId('obrys-obiektu');
    await expect(obrysy.first()).toBeAttached();
    for (const obrys of await obrysy.all()) {
      const wypelnienie = await kolor(obrys, 'fill');
      expect(jasnosc(wypelnienie)).toBeLessThan(0.15);
      expect(await jasnoscElementu(obrys, 'stroke')).toBeGreaterThan(0.3);
    }
    const nazwa = page.getByTestId('etykieta-obiektu').first();
    await expect(nazwa).toBeAttached();
    const dom = page.locator(
      '[data-testid="obiekt"][data-typ="house"] [data-testid="obrys-obiektu"]',
    );
    const [napis, tlo] = [await jasnoscElementu(nazwa, 'fill'), await jasnoscElementu(dom, 'fill')];
    expect(kontrast(napis, tlo)).toBeGreaterThanOrEqual(4.5);
  });

  test('zaznaczenie i wymiary zaznaczonego obiektu są czytelne na ciemnym rzucie', async ({
    page,
  }) => {
    await otworz(page);
    const dom = page.locator(
      '[data-testid="obiekt"][data-typ="house"] [data-testid="obrys-obiektu"]',
    );
    const ramka = await dom.boundingBox();
    if (!ramka) throw new Error('brak domu na rzucie');
    await page.mouse.click(ramka.x + ramka.width / 2, ramka.y + ramka.height / 2);
    await expect(dom).toHaveAttribute('stroke-width', '3');
    const tlo = await jasnoscElementu(page.getByTestId('rzut'), 'backgroundColor');
    expect(kontrast(await jasnoscElementu(dom, 'stroke'), tlo)).toBeGreaterThanOrEqual(3);
    const doGranicy = page.getByTestId('wymiar-do-granicy').first();
    await expect(doGranicy).toBeAttached();
    const etykiety = doGranicy.locator('text');
    expect(kontrast(await jasnoscElementu(etykiety.first(), 'fill'), tlo)).toBeGreaterThanOrEqual(
      4.5,
    );
  });
});

/** Nakładki DOM nad sceną 3D: tekst vs tło (półprzezroczyste) nad skrajnymi tłami: noc i niebo. */
async function sprawdzNakladke(element: Locator, opis: string) {
  const [tekst, tlo] = [await kolor(element, 'color'), await kolor(element, 'backgroundColor')];
  expect(tlo[3], `${opis}: tło nakładki nie jest przezroczyste`).toBeGreaterThan(0.5);
  expect(tekst, `${opis}: kolor tekstu różny od tła`).not.toEqual(tlo);
  for (const [nazwa, scena] of [
    ['nad nocą', 0],
    ['nad jasnym niebem', 255],
  ] as const) {
    const kont = kontrast(jasnosc(tekst), jasnosc(naTle(tlo, scena)));
    expect(kont, `${opis} ${nazwa}`).toBeGreaterThanOrEqual(4.5);
  }
}

for (const [motyw, ciemny] of [
  ['Ciemny', true],
  ['Jasny', false],
] as const) {
  test(`nakładki sceny 3D czytelne w motywie ${motyw.toLowerCase()}, w dzień i w nocy`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await otworz(page, '/?diagnostyka=1');
    await wybierzMotyw(page, motyw);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    const scena = page.getByTestId('scena-3d');
    await expect(scena).toBeVisible();
    await page.waitForFunction(
      () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
    );
    // Nie ma „jasnego arkusza” także wokół sceny.
    await expect(page.locator('.arkusz-jasny')).toHaveCount(0);
    // Na telefonie panel słońca jest zwinięty pod przyciskiem „Słońce” (E23-04b) — rozwijamy go.
    const rozwin = page.getByTestId('slonce-przycisk');
    if (await rozwin.isVisible()) await rozwin.click();

    for (const godzina of ['720', '0']) {
      await page.getByTestId('slonce-godzina').fill(godzina);
      await expect(page.getByTestId('slonce-godzina')).toHaveValue(godzina);
      const nakladki: [string, Locator][] = [
        ['panel słońca', page.getByTestId('slonce-panel')],
        ['przycisk jakości', page.getByTestId('jakosc-przycisk')],
        ['Dopasuj widok', scena.getByRole('button', { name: 'Dopasuj widok' })],
        ['Spacer', scena.getByRole('button', { name: 'Spacer', exact: true })],
        ['diagnostyka', page.getByTestId('diagnostyka-3d')],
      ];
      for (const [opis, element] of nakladki) {
        await expect(element).toBeVisible();
        await sprawdzNakladke(element, `${opis} (godz. ${godzina})`);
        // Powierzchnia nakładki wg motywu: ciemna w ciemnym, jasna w jasnym.
        const tlo = await kolor(element, 'backgroundColor');
        const j = jasnosc(naTle(tlo, ciemny ? 0 : 255));
        if (ciemny) expect(j, opis).toBeLessThan(0.1);
        else expect(j, opis).toBeGreaterThan(0.7);
      }
    }
  });
}
